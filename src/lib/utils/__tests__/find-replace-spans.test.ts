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
});
