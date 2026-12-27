import { describe, expect, it } from "vitest";

import { HLJS_LANGUAGES } from "../registry";
import { highlightWith, paletteCovers, spanClassLists } from "./helpers";
import { FIXTURES } from "./fixtures";

/**
 * The export contract: every `.hljs-*` class any registered language emits
 * must resolve to a palette entry in `HLJS_COLORS` (`$lib/export/highlight`).
 * A class that does not resolve renders uncolored in Typst PDF / DOCX / ODT
 * and in the sampled theme colours — silently, because the viewer still
 * styles it through CSS. This test is the tripwire.
 */
describe("highlight.js grammar contract", () => {
  it("has one fixture per registered language (and no extras)", () => {
    expect(Object.keys(FIXTURES).sort()).toEqual(
      Object.keys(HLJS_LANGUAGES).sort(),
    );
  });

  for (const [language, fixture] of Object.entries(FIXTURES)) {
    it(`${language}: emitted classes are covered by HLJS_COLORS`, async () => {
      const html = await highlightWith(language, fixture);
      const uncovered = spanClassLists(html)
        .filter((classes) => !paletteCovers(classes))
        .map((classes) => classes.join(" "));
      expect(
        uncovered,
        `uncovered class attribute(s): ${uncovered.join(", ")}`,
      ).toEqual([]);
    });
  }

  it("aliases resolve to a registered language", async () => {
    const { HLJS_ALIASES } = await import("../registry");
    for (const [alias, base] of Object.entries(HLJS_ALIASES)) {
      expect(base, `alias "${alias}"`).toBeOneOf(Object.keys(HLJS_LANGUAGES));
      expect(alias).not.toBeOneOf(Object.keys(HLJS_LANGUAGES));
    }
  });

  it("cuda highlights through the cpp grammar", async () => {
    expect(await highlightWith("cuda", FIXTURES.cpp)).toBe(
      await highlightWith("cpp", FIXTURES.cpp),
    );
  });
});
