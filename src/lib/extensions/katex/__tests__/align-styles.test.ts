import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

/**
 * Pins the `align=right` display-math rules in markdown.css. These mirror
 * KaTeX's own `.fleqn` flush-left rule and the exporter capture host's
 * CAPTURE_HOST_STYLE rules (src/lib/export/math-render.ts) — keep the
 * three in sync.
 */
const cssPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../styles/markdown.css",
);
const flat = readFileSync(cssPath, "utf8").replace(/\s+/g, " ");

function ruleFor(flattenedSelector: string): string {
  const start = flat.indexOf(flattenedSelector);
  expect(start).toBeGreaterThanOrEqual(0);

  const end = flat.indexOf("}", start);
  expect(end).toBeGreaterThan(start);

  return flat.slice(start, end);
}

describe("math align styles (markdown.css)", () => {
  it("right-flushes display math for data-align=right (the fleqn mirror)", () => {
    const rule = ruleFor(
      '.viewer-content .katex-block[data-align="right"] .katex-display > .katex {',
    );
    expect(rule).toContain("text-align: right;");
  });

  it("lets the right-side equation tag join the line box so it is not overlapped", () => {
    const rule = ruleFor(
      '.viewer-content .katex-block[data-align="right"] .katex-display:not(.leqno) > .katex > .katex-html > .tag {',
    );
    // Static placement reserves layout space for the tag (KaTeX's
    // absolute right: 0 would sit under the right-flush formula); the
    // gap keeps it visually distinct, and leqno keeps its absolute
    // left-edge placement.
    expect(rule).toContain("position: static;");
    expect(rule).toContain("margin-left: 1em;");
    expect(rule).not.toContain("position: absolute;");
  });
});
