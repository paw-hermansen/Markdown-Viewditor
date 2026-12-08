// @vitest-environment jsdom
/**
 * Painting the shared match list into the rendered document: precise marks
 * for what the user sees, block marks for matches with no visible text, and
 * nothing ever written inside generated content.
 */
import MarkdownIt from "markdown-it";
import { describe, expect, it } from "vitest";

import { findMatches } from "$lib/utils/find-matches";
import { buildVisibleProjection } from "$lib/utils/visible-projection";
import {
  clearViewerFind,
  paintViewerFind,
  revealViewerFind,
} from "$lib/utils/viewer-find";

const md = new MarkdownIt({ html: true, linkify: true, typographer: true });

function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

/** Full pipeline: source -> projection -> matches -> painted DOM. */
function paintFromMarkdown(
  source: string,
  html: string,
  query: string,
  activeIndex = 0,
) {
  const projection = buildVisibleProjection(source, md.parse(source, {}));
  const { matches } = findMatches(source, projection, query);
  const root = mount(html);
  const painted = paintViewerFind(root, {
    source,
    matches,
    activeIndex,
    projection,
  });
  return { root, painted, matches };
}

describe("paintViewerFind", () => {
  it("paints what the user sees across formatting (the 'some words' case)", () => {
    const { root, matches } = paintFromMarkdown(
      "**some** ~~words~~",
      '<p data-line="1"><strong>some</strong> <del>words</del></p>',
      "some words",
      -1,
    );
    expect(matches).toHaveLength(1);

    const marks = root.querySelectorAll("mark.viewer-find-hit");
    // The match spans three text nodes; each piece is wrapped.
    expect([...marks].map((m) => m.textContent)).toEqual([
      "some",
      " ",
      "words",
    ]);
    expect(root.textContent).toBe("some words");
    expect(root.querySelector("mark.viewer-find-hit-active")).toBeNull();
  });

  it("marks the active match with the active class", () => {
    const { root } = paintFromMarkdown(
      "foo foo",
      '<p data-line="1">foo foo</p>',
      "foo",
      1,
    );
    expect(root.querySelectorAll("mark.viewer-find-hit")).toHaveLength(2);
    const active = root.querySelector("mark.viewer-find-hit-active");
    expect(active).not.toBeNull();
    expect(active?.classList.contains("viewer-find-hit")).toBe(true);
  });

  it("consumes each occurrence once (per-block resume)", () => {
    const { root } = paintFromMarkdown(
      "foo foo",
      '<p data-line="1">foo foo</p>',
      "foo",
    );
    root.normalize(); // drop the empty text nodes splitting leaves behind
    const marks = root.querySelectorAll("mark.viewer-find-hit");
    expect(marks).toHaveLength(2);
    // First mark wraps the first word, second the second — not both the first.
    expect(marks[0].previousSibling).toBeNull();
    expect(marks[1].previousSibling?.textContent).toBe(" ");
  });

  it("paints the visible footprint of a syntax-only match", () => {
    const { root } = paintFromMarkdown(
      "**bold**",
      '<p data-line="1"><strong>bold</strong></p>',
      "**bold**",
    );
    // The query is source syntax; the replace span shows as "bold".
    expect(
      [...root.querySelectorAll("mark")].map((m) => m.textContent),
    ).toEqual(["bold"]);
    expect(root.querySelector(".viewer-find-hit-block")).toBeNull();
    expect(root.textContent).toBe("bold");
  });

  it("block-marks a match whose span shows no text at all", () => {
    // A heading's "# " prefix: pure source, no visible footprint.
    const { root } = paintFromMarkdown(
      "# Head",
      '<h1 data-line="1">Head</h1>',
      "# ",
    );
    expect(root.querySelectorAll("mark")).toHaveLength(0);
    const block = root.querySelector(".viewer-find-hit-block");
    expect(block?.tagName).toBe("H1");
    expect(block?.classList.contains("viewer-find-hit-block-active")).toBe(
      true,
    );
    expect(root.textContent).toBe("Head");
  });

  it("marks the whole element when a match cuts its markup", () => {
    const { root, matches } = paintFromMarkdown(
      "with **bold**, *italic*, ***bold-italic*** here",
      '<p data-line="1">with <strong>bold</strong>, <em>italic</em>, ' +
        "<strong><em>bold-italic</em></strong> here</p>",
      " bold",
      1,
    );
    expect(matches).toHaveLength(2);
    // Match 1 (" bold" in with **bold**) cuts the ** opener but adds only
    // markup to its replace span: its footprint stays " bold". Match 2
    // (" bold" in bold-italic) cuts the *** opener and its replace span
    // swallows visible text too, so the mark covers " bold-italic".
    const marks = [...root.querySelectorAll("mark")];
    expect(marks.map((m) => m.textContent)).toEqual([
      " ",
      "bold",
      " ",
      "bold-italic",
    ]);
  });

  it("finds relocated content wherever the Viewer shows it (footnotes)", () => {
    const source = "body text\n\n[^1]: smith showed\n";
    const { root } = paintFromMarkdown(
      source,
      '<p data-line="1">body text</p>' +
        '<section class="footnotes" data-line="5">' +
        "<p>smith showed</p></section>",
      "smith showed",
    );
    const marks = root.querySelectorAll("mark.viewer-find-hit");
    expect(marks).toHaveLength(1);
    expect(marks[0].closest("section.footnotes")).not.toBeNull();
  });

  it("never mutates generated content, block-marking instead", () => {
    const html =
      '<div data-line="1" class="math-block">' +
      '<span class="katex"><span class="katex-mathml">' +
      "<math><annotation>x^2</annotation></math></span></span></div>";
    const { root } = paintFromMarkdown("$$x^2$$", html, "x^2");
    expect(root.querySelectorAll("mark")).toHaveLength(0);
    expect(root.querySelector(".viewer-find-hit-block")).not.toBeNull();
    // The KaTeX subtree is untouched.
    expect(root.querySelector(".katex")?.innerHTML).toContain("annotation");
  });

  it("matches collapsed whitespace against the DOM's runs", () => {
    // The projection collapses "a  b" to "a b"; the DOM keeps both spaces.
    const { root } = paintFromMarkdown(
      "a  b",
      '<p data-line="1">a  b</p>',
      "a b",
    );
    const marks = root.querySelectorAll("mark.viewer-find-hit");
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe("a  b");
    expect(root.textContent).toBe("a  b");
  });

  it("clearing restores the original markup", () => {
    const html = '<p data-line="1"><strong>some</strong> <del>words</del></p>';
    const { root } = paintFromMarkdown(
      "**some** ~~words~~",
      html,
      "some words",
    );
    expect(root.querySelectorAll("mark").length).toBeGreaterThan(0);

    clearViewerFind(root);
    expect(root.querySelectorAll("mark")).toHaveLength(0);
    expect(root.querySelector("[class*=viewer-find-hit]")).toBeNull();
    expect(root.innerHTML).toBe(html);
  });

  it("revealViewerFind centers the active match in the container", () => {
    const { root } = paintFromMarkdown(
      "foo foo",
      '<p data-line="1">foo foo</p>',
      "foo",
      1,
    );
    const container = document.createElement("div");
    const active = root.querySelector("mark.viewer-find-hit-active")!;
    active.getBoundingClientRect = () => ({ top: 400, bottom: 420 }) as DOMRect;
    container.getBoundingClientRect = () =>
      ({ top: 0, height: 200 }) as DOMRect;

    expect(revealViewerFind(container)).toBe(true);
    expect(container.scrollTop).toBe(310); // center of (400..420) minus 100
  });
});
