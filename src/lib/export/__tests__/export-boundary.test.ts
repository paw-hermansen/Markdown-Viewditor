import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Pins the boundary the review harness exposed: the export render core (the
 * modules the headless docs-export harness evaluates — `blocks.ts` of each
 * format plus the shared highlight pipeline) must not import Svelte stores.
 * The harness compiles parts of the app differently from the desktop build,
 * and a runes store (`$state`) in these modules threw
 * "ReferenceError: $state is not defined" in every export gate.
 *
 * Display settings that exports must follow (pretty symbols) flow through
 * the plain mirror in `$lib/highlight/pretty/mode.ts` instead; UI-side
 * modules like `export/option-settings.ts` may use stores freely.
 */
describe("export render-core boundary", () => {
  // Paths relative to `src/lib/` (this test lives in `src/lib/export/__tests__`).
  const core = [
    "export/highlight.ts",
    "export/odt/blocks.ts",
    "export/odt/highlight.ts",
    "export/docx/blocks.ts",
    "export/typst/highlight.ts",
    "highlight/pretty/apply.ts",
    "highlight/pretty/mode.ts",
    "highlight/pretty/lean4.ts",
  ];

  for (const file of core) {
    it(`src/lib/${file} imports no Svelte stores`, () => {
      const src = readFileSync(
        new URL(`../../${file}`, import.meta.url),
        "utf8",
      );
      expect(src, file).not.toMatch(/\$lib\/stores\//);
      // rune CALLS only — prose may legitimately mention them in comments
      expect(src, file).not.toMatch(
        /\$state\s*(?:<|\()|\$derived\s*(?:<|\()|\$effect\s*\(/,
      );
    });
  }
});
