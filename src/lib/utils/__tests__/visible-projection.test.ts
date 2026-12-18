import MarkdownIt from "markdown-it";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import {
  SEGMENT_BARRIER,
  buildVisibleProjection,
  projectVisible,
  type ProjectionOptions,
} from "$lib/utils/visible-projection";

const md = new MarkdownIt({ html: true, linkify: true, typographer: true });

function project(src: string, options?: ProjectionOptions) {
  return buildVisibleProjection(src, md.parse(src, {}), options);
}

describe("buildVisibleProjection", () => {
  it("maps plain text 1:1 to source offsets", () => {
    const p = project("hello world");
    expect(p.text).toBe("hello world");
    expect(p.spans).toHaveLength(11);
    expect(p.spans[0]).toEqual({ start: 0, end: 1 });
    expect(p.spans[10]).toEqual({ start: 10, end: 11 });
  });

  it("maps visible text across inline markup and pairs the delimiters", () => {
    const p = project("**some** ~~words~~");
    expect(p.text).toBe("some words");
    // "some" -> [2,6), the space -> [8,9), "words" -> [11,16)
    expect(p.spans).toEqual([
      { start: 2, end: 3 },
      { start: 3, end: 4 },
      { start: 4, end: 5 },
      { start: 5, end: 6 },
      { start: 8, end: 9 },
      { start: 11, end: 12 },
      { start: 12, end: 13 },
      { start: 13, end: 14 },
      { start: 14, end: 15 },
      { start: 15, end: 16 },
    ]);
    expect(p.pairs).toEqual([
      { open: { start: 0, end: 2 }, close: { start: 6, end: 8 } },
      { open: { start: 9, end: 11 }, close: { start: 16, end: 18 } },
    ]);
  });

  it("gives escapes their full source form as extent", () => {
    const p = project("a \\*star\\*");
    expect(p.text).toBe("a *star*");
    expect(p.spans[2]).toEqual({ start: 2, end: 4 }); // \*
    expect(p.spans[7]).toEqual({ start: 8, end: 10 }); // \*
  });

  it("decodes entities but leaves bogus ones literal", () => {
    const p = project("x &copy; &bogus; y");
    expect(p.text).toBe("x \u00a9 &bogus; y");
    expect(p.spans[2]).toEqual({ start: 2, end: 8 }); // the entity spans its whole source form
    expect(p.spans[4]).toEqual({ start: 9, end: 10 }); // literal &
    expect(p.spans[12]).toEqual({ start: 17, end: 18 }); // y
  });

  it("maps typographer transforms over their multi-char source", () => {
    const p = project('say "hi" -- ok...');
    expect(p.text).toBe("say \u201chi\u201d \u2013 ok\u2026");
    expect(p.spans[9]).toEqual({ start: 9, end: 11 }); // -- -> –
    expect(p.spans[13]).toEqual({ start: 14, end: 17 }); // ... -> …
  });

  it("collapses whitespace runs in prose like the Viewer does", () => {
    const p = project("a  b\tc");
    expect(p.text).toBe("a b c");
    expect(p.spans[1]).toEqual({ start: 1, end: 3 });
  });

  it("keeps fenced code verbatim (<pre> preserves it)", () => {
    const p = project("```\nl1\nl2  x\n```");
    expect(p.text).toBe("l1\nl2  x\n");
    expect(p.spans[5]).toEqual({ start: 9, end: 10 }); // first of the two spaces
  });

  it("maps example-fence content that starts with backticks verbatim", () => {
    // The content of an example fence (a fence showing a nested fence)
    // starts with the delimiter's own characters: it must not be scanned
    // onto the opening delimiter and truncated there.
    const p = project("````\n```js\nlet x\n```\n````");
    expect(p.text).toBe("```js\nlet x\n```\n");
    expect(p.spans[0]).toEqual({ start: 5, end: 6 }); // first content backtick
    expect(p.spans[p.spans.length - 1]).toEqual({ start: 20, end: 21 });
  });

  it("keeps inline code but pairs its backticks", () => {
    const p = project("run `co*de` now");
    expect(p.text).toBe("run co*de now");
    expect(p.pairs).toEqual([
      { open: { start: 4, end: 5 }, close: { start: 10, end: 11 } },
    ]);
  });

  it("excludes generated fence content, includes plain fences", () => {
    const options: ProjectionOptions = {
      isGeneratedFence: (lang) => lang === "math",
    };
    expect(project("```math\nx^2\n```", options).text).toBe("");
    expect(project("```js\nlet x\n```", options).text).toBe("let x\n");
  });

  it("keeps link text but not the destination, and pairs the markup", () => {
    const p = project("[link](http://x.y)");
    expect(p.text).toBe("link");
    expect(p.pairs).toEqual([
      { open: { start: 0, end: 1 }, close: { start: 5, end: 18 } },
    ]);
  });

  it("treats images as a barrier: no match may jump across them", () => {
    const p = project("and ![alt](img.png) now");
    expect(p.text).toBe(`and ${SEGMENT_BARRIER} now`);
  });

  it("maps soft/hard breaks to their newline", () => {
    const p = project("para one\npara two  \nhard");
    expect(p.text).toBe("para one para two hard");
    expect(p.spans[8]).toEqual({ start: 8, end: 9 }); // softbreak -> \n
    expect(p.spans[17]).toEqual({ start: 19, end: 20 }); // hardbreak -> \n
  });

  it("separates paragraphs with a segment barrier", () => {
    expect(project("one\n\ntwo").text).toBe(`one${SEGMENT_BARRIER}two`);
  });

  it("separates table cells with segment barriers", () => {
    const p = project("| a | b |\n| --- | --- |\n| c | d |");
    expect(p.text).toBe(
      `a${SEGMENT_BARRIER}b${SEGMENT_BARRIER}c${SEGMENT_BARRIER}d`,
    );
  });

  it("keeps blockquote prefixes out of the text but pairs inline markup", () => {
    const p = project("> quote **b**\n> line2");
    expect(p.text).toBe("quote b line2");
    // The `**` pair must not include the `> ` block markers.
    expect(p.pairs).toEqual([
      { open: { start: 8, end: 10 }, close: { start: 11, end: 13 } },
    ]);
  });

  it("maps heading text without its # prefix", () => {
    expect(project("# Head").text).toBe("Head");
  });

  it("never emits intraword underscores as markup", () => {
    expect(project("snake_case_id").text).toBe("snake_case_id");
    expect(project("snake_case_id").pairs).toEqual([]);
  });
});

describe("projectVisible (app pipeline)", () => {
  it("drops {#custom-id} from the visible text", async () => {
    const p = await projectVisible("# Head {#x}");
    expect(p.text).toBe("Head");
  });

  it("excludes inline math content from the visible text", async () => {
    const p = await projectVisible("before $$x^2$$ after");
    expect(p.text).not.toContain("x^2");
    expect(p.text).toContain("before");
    expect(p.text).toContain("after");
  });

  it("excludes extension fence content (mermaid)", async () => {
    const p = await projectVisible("```mermaid\ngraph TD\n```");
    expect(p.text).not.toContain("graph TD");
  });

  it("excludes fenced math content (KaTeX renders it as typeset math)", async () => {
    const p = await projectVisible("```math\nx^2\n```");
    expect(p.text).not.toContain("x^2");
  });
});
