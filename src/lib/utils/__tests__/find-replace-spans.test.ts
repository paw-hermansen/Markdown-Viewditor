// @vitest-environment jsdom
/**
 * Replace-span regressions against the full rendering fixture. A scanner
 * bug once collapsed the visible projection to a handful of characters,
 * which left `expandSpan`'s snap without boundaries: it leapt thousands of
 * characters and Replace deleted everything in between (a match at line 206
 * wiped back to line 21).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { findMatches } from "$lib/utils/find-matches";
import { projectVisible } from "$lib/utils/visible-projection";

const FIXTURE = "testing/Rendering-All.md";

describe("replace spans on the rendering fixture", () => {
  it("keeps every expand span inside its own block", async () => {
    const source = readFileSync(FIXTURE, "utf-8");
    const projection = await projectVisible(source);
    const { matches } = findMatches(source, projection, "char");

    // The projection must cover the document, not a fragment of it.
    expect(projection.text.length).toBeGreaterThan(5000);
    expect(matches.length).toBeGreaterThan(3);

    for (const m of matches) {
      const size = m.expandTo - m.expandFrom;
      expect(
        size,
        `match at line ${m.line} expands ${size} chars`,
      ).toBeLessThan(400);
    }
  });

  it("is not derailed by text duplicated in the frontmatter", async () => {
    const source = [
      "---",
      "title: Rendering Test \u2014 All Features",
      "---",
      "",
      "# Rendering Test \u2014 All Features",
      "",
      "A paragraph with char in it.",
    ].join("\n");
    const projection = await projectVisible(source);
    // The heading's full text must be mapped, not truncated onto the
    // frontmatter's earlier copy.
    expect(projection.text).toContain("Rendering Test \u2014 All Features");
    expect(projection.text).toContain("A paragraph with char in it.");

    const { matches } = findMatches(source, projection, "char");
    expect(matches).toHaveLength(1);
    expect(matches[0].expandTo - matches[0].expandFrom).toBe(4);
  });
});

describe("matches outside modeled segments", () => {
  it("replaces raw-HTML-block text exactly, without touching surroundings", async () => {
    const source = [
      "Filler paragraph one with words.",
      "",
      '<meta charset="UTF-8" />',
    ].join("\n");
    const projection = await projectVisible(source);
    const { matches } = findMatches(source, projection, "char");
    expect(matches).toHaveLength(1);
    // Just the matched text: the tag prefix and block boundary stay put.
    expect([matches[0].expandFrom, matches[0].expandTo]).toEqual([
      matches[0].from,
      matches[0].to,
    ]);
    expect(source.slice(matches[0].from, matches[0].to)).toBe("char");
  });

  it("replaces a fence-info match exactly, never the fence line", async () => {
    // The info string is unmodeled markup inside the fence's region: there
    // is no element to keep whole, so the snap must not swallow the fence
    // line around the match (Replace would delete the fence).
    const source = "```js {highlight}\nlet x = 1;\n```";
    const projection = await projectVisible(source);
    const { matches } = findMatches(source, projection, "highlight");
    expect(matches).toHaveLength(1);
    expect([matches[0].expandFrom, matches[0].expandTo]).toEqual([
      matches[0].from,
      matches[0].to,
    ]);
  });
});

describe("the shipped docs keep exact spans in fences", () => {
  it.each([
    ["docs/Math.md", "leqno"],
    ["docs/Mermaid.md", "mermaid {"],
  ])("%s: %j", async (file, query) => {
    // Both queries live in fence info strings and inside example fences —
    // neither cuts markup, so every replace span must be the match itself.
    // A span that grows here rewrites a whole fence line on Replace.
    const source = readFileSync(file, "utf-8");
    const projection = await projectVisible(source);
    const { matches } = findMatches(source, projection, query);
    expect(matches.length).toBeGreaterThan(3);
    for (const m of matches) {
      expect([m.expandFrom, m.expandTo], `line ${m.line}`).toEqual([
        m.from,
        m.to,
      ]);
    }
  });
});

describe("visible text stays searchable after transformations", () => {
  it("keeps smart-quoted separators between formatted phrases", async () => {
    // The separator run (\u201d and \u201c in the content, plain quotes in
    // the source) used to be dropped: the resync probed with transformed
    // content text and could never find it in the source.
    const src = 'x "**more** ~~words~~" and "~~more~~ **words**" y';
    const projection = await projectVisible(src);
    expect(projection.text).toContain(" and ");
    const { matches } = findMatches(src, projection, "more words");
    expect(matches).toHaveLength(2);
  });

  it("keeps escapes and entities in the visible text", async () => {
    const src = "a \\*star\\* &amp; **more** ~~words~~ and ~~more~~ **words**";
    const projection = await projectVisible(src);
    expect(projection.text).toContain("*star* & ");
    const { matches } = findMatches(src, projection, "more words");
    expect(matches).toHaveLength(2);
  });
});

describe("duplicate text cannot hide later matches", () => {
  it("finds both formatted phrases even when earlier text repeats them", async () => {
    // The title repeats the phrase text; a run that resynced onto the wrong
    // copy used to poison everything after it.
    const src = [
      "---",
      "title: more words",
      "---",
      "",
      "# more words",
      "",
      "filler **more** ~~words~~ filler",
      "",
      "~~more~~ **words**",
    ].join("\n");
    const projection = await projectVisible(src);
    const { matches } = findMatches(src, projection, "more words");

    const phrase2 = src.indexOf("~~more~~ **words**");
    const phrase1 = src.indexOf("**more** ~~words~~");
    // Both formatted phrases are matched (kind "text"), wherever they sit.
    expect(
      matches.some((m) => m.kind === "text" && m.from === phrase1 + 2),
    ).toBe(true);
    expect(
      matches.some((m) => m.kind === "text" && m.from === phrase2 + 2),
    ).toBe(true);
  });
});
