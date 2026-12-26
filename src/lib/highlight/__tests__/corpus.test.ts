import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { FIXTURES } from "./fixtures";

/**
 * `testing/Highlight-Languages.md` is the human-review corpus for syntax
 * highlighting; this test keeps it an exact mirror of the grammar contract
 * fixtures (one block per language, same content).
 */
describe("testing/Highlight-Languages.md", () => {
  const md = readFileSync("testing/Highlight-Languages.md", "utf8");
  const blocks = new Map<string, string>();
  for (const m of md.matchAll(
    /^```(\w+)(?:[ \t]+\{[^}\n]*\})?\n([\s\S]*?)\n```$/gm,
  )) {
    blocks.set(m[1], m[2]);
  }

  it("has exactly one block per fixture, with identical content", () => {
    expect([...blocks.keys()].sort()).toEqual(Object.keys(FIXTURES).sort());
    for (const [language, code] of Object.entries(FIXTURES)) {
      expect(blocks.get(language), `block for ${language}`).toBe(code);
    }
  });
});
