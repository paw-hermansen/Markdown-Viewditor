// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { findMatches } from "$lib/utils/find-matches";
import { buildVisibleProjection } from "$lib/utils/visible-projection";
import { expandReplacement } from "$lib/utils/find-matches";
import MarkdownIt from "markdown-it";

const md = new MarkdownIt({ html: true, linkify: true, typographer: true });
function proj(src: string) {
  return buildVisibleProjection(src, md.parse(src, {}));
}

/**
 * The examples in docs/FindAndReplace.md, verified against the real code —
 * the guide must not drift from what the dialog does.
 */
describe("docs/FindAndReplace.md examples", () => {
  it("quick start: 'two eggs' finds one, 'the recipe' source forms", () => {
    const src = "The recipe needs **two** eggs and ~~three~~ cups of flour.";
    const p = proj(src);
    const { matches } = findMatches(src, p, "two eggs");
    expect(matches).toHaveLength(1);
    expect(src.slice(matches[0].expandFrom, matches[0].expandTo)).toBe(
      "**two** eggs",
    );
    const { matches: m2 } = findMatches(src, p, "**two**");
    expect(m2).toHaveLength(1);
    expect(src.slice(m2[0].expandFrom, m2[0].expandTo)).toBe("**two**");
  });

  it("whitespace flexible + hello world", () => {
    const src =
      "He said *hello* **world** twice.\nHe said hello\nworld across a wrapped line.\n\nAnd hello  world with two spaces.";
    const p = proj(src);
    // across markup, across a wrapped line, and across doubled spaces
    expect(findMatches(src, p, "hello world").matches).toHaveLength(3);
  });

  it("big-deal quirk", () => {
    const src = "Sizes: **small**, ***big-deal***.";
    const p = proj(src);
    const { matches } = findMatches(src, p, " big");
    expect(matches).toHaveLength(1);
    expect(src.slice(matches[0].expandFrom, matches[0].expandTo)).toBe(
      " ***big-deal***",
    );
    expect(p.text.slice(matches[0].expandPFrom!, matches[0].expandPTo!)).toBe(
      " big-deal",
    );
    // replace with " huge" rewrites the whole span
    const out =
      src.slice(0, matches[0].expandFrom) +
      " huge" +
      src.slice(matches[0].expandTo);
    expect(out).toBe("Sizes: **small**, huge.");
  });

  it("regex date reorder", () => {
    const src = "Due 2026-12-08.";
    const p = proj(src);
    const { matches } = findMatches(src, p, "(\\d{4})-(\\d{2})-(\\d{2})", {
      regexp: true,
    });
    expect(matches).toHaveLength(1);
    const m = matches[0];
    const out =
      src.slice(0, m.expandFrom) +
      expandReplacement("$3/$2/$1", m.captures) +
      src.slice(m.expandTo);
    expect(out).toBe("Due 08/12/2026.");
  });

  it("syntax search '**world**'", () => {
    const src = "He said *hello* **world** twice.";
    const p = proj(src);
    const { matches } = findMatches(src, p, "**world**");
    expect(matches).toHaveLength(1);
  });
});
