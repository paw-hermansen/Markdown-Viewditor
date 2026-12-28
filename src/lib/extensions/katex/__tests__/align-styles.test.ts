import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { CAPTURE_HOST_STYLE } from "$lib/export/raster/math-png";

/**
 * Pins the display-math equation-number space contract in markdown.css
 * ("Display-math equation-number space contract") and its capture-host
 * mirror (export/raster/math-png.ts CAPTURE_HOST_STYLE) — keep the two in
 * sync: the capture host is outside `.viewer-content`, so the viewer's
 * scoped rules never reach it and a drift bakes into exported pixels.
 */
const cssPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../styles/markdown.css",
);
const flat = readFileSync(cssPath, "utf8").replace(/\s+/g, " ");

function ruleFor(flattenedSelector: string, css = flat): string {
  const start = css.indexOf(flattenedSelector);
  expect(start).toBeGreaterThanOrEqual(0);

  const end = css.indexOf("}", start);
  expect(end).toBeGreaterThan(start);

  return css.slice(start, end);
}

/** All `selector { declarations }` pairs of a stylesheet (comments stripped). */
function rulesOf(css: string): Array<{ selector: string; body: string }> {
  const rules: Array<{ selector: string; body: string }> = [];
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    rules.push({
      selector: match[1].trim().replace(/\s+/g, " "),
      body: match[2].trim().replace(/\s+/g, " "),
    });
  }
  return rules;
}

describe("math align styles (markdown.css)", () => {
  it("right-flushes display math for data-align=right (the fleqn mirror)", () => {
    const rule = ruleFor(
      '.viewer-content .katex-block[data-align="right"] .katex-display > .katex {',
    );
    expect(rule).toContain("text-align: right;");
  });

  it("kills the stock fleqn mathindent for data-align=left", () => {
    // KaTeX's .fleqn rule adds an unconditional 2em left indent (LaTeX's
    // \mathindent); the app reserves number space only when the formula
    // has a number, so left-aligned math sits flush at the margin.
    const rule = ruleFor(
      '.viewer-content .katex-block[data-align="left"] .katex-display.fleqn > .katex {',
    );
    expect(rule).toContain("padding-left: 0;");
  });

  it("carries the formula↔number gap on the number's inner edge (both sides)", () => {
    // The .tag box is then exactly (number + 1em gap) in every placement —
    // the reservation math-tag-fit.ts measures.
    const rule = ruleFor(
      ".viewer-content .katex-display > .katex > .katex-html > .tag {",
    );
    expect(rule).toContain("padding-left: 1em;");
    const leqno = ruleFor(
      ".viewer-content .katex-display.leqno > .katex > .katex-html > .tag {",
    );
    expect(leqno).toContain("padding-left: 0;");
    expect(leqno).toContain("padding-right: 1em;");
  });

  it("lets the right-side equation number join the line box so it is not overlapped", () => {
    const rule = ruleFor(
      '.viewer-content .katex-block[data-align="right"] .katex-display:not(.leqno) > .katex > .katex-html > .tag {',
    );
    // Static placement reserves layout space for the number (KaTeX's
    // absolute right: 0 would sit under the right-flush formula); the gap
    // is the shared tag padding above.
    expect(rule).toContain("position: static;");
    expect(rule).not.toContain("position: absolute;");
    expect(rule).not.toContain("margin-left:");
  });

  it("flex-pins align=left's number to the right margin (auto margin = hug when snug)", () => {
    const layout = ruleFor(
      '.viewer-content .katex-block[data-align="left"][data-tag="right"]:not([data-tag-multiline]) .katex-display > .katex > .katex-html {',
    );
    expect(layout).toContain("display: flex;");
    expect(layout).toContain("align-items: baseline;");
    const tag = ruleFor(
      '.viewer-content .katex-block[data-align="left"][data-tag="right"]:not([data-tag-multiline]) .katex-display > .katex > .katex-html > .tag {',
    );
    expect(tag).toContain("margin-left: auto;");
  });

  it("flex-pins align=right+leqno's number to the left margin (the mirror)", () => {
    const layout = ruleFor(
      '.viewer-content .katex-block[data-align="right"][data-tag="left"]:not([data-tag-multiline]) .katex-display > .katex > .katex-html {',
    );
    expect(layout).toContain("display: flex;");
    expect(layout).toContain("align-items: baseline;");
    const tag = ruleFor(
      '.viewer-content .katex-block[data-align="right"][data-tag="left"]:not([data-tag-multiline]) .katex-display > .katex > .katex-html > .tag {',
    );
    expect(tag).toContain("margin-right: auto;");
  });

  it("keeps align=left+leqno's number in the line box before the formula (adaptive gutter)", () => {
    const rule = ruleFor(
      '.viewer-content .katex-block[data-align="left"][data-tag="left"] .katex-display > .katex > .katex-html > .tag {',
    );
    expect(rule).toContain("position: static;");
    expect(rule).not.toContain("position: absolute;");
  });

  it("switches centered math to pair mode via .katex-pair and hug-cell selectors", () => {
    const statics = rulesOf(flat).filter((r) => r.body === "position: static;");
    const selectors = statics.flatMap((r) =>
      r.selector.split(",").map((s) => s.trim()),
    );
    expect(selectors).toContain(
      ".viewer-content .katex-block.katex-pair .katex-display > .katex > .katex-html > .tag",
    );
    expect(selectors).toContain(
      ".viewer-content .katex-block[data-tag-multiline] .katex-display > .katex > .katex-html > .tag",
    );
    // The CSS half of the switch: hug-width layout cells (cols=auto rows
    // and width=auto columns) pair without waiting for math-tag-fit.ts.
    expect(
      selectors.some(
        (s) => s.includes(".md-layout-auto") && s.includes("[data-tag]"),
      ),
    ).toBe(true);
    expect(
      selectors.some(
        (s) =>
          s.includes('[data-col-width="auto"]') && s.includes("[data-tag]"),
      ),
    ).toBe(true);
  });

  it("keeps the MathML screen-reader box out of the right-edge overflow", () => {
    // The mathml box is absolute with auto edges: right-flushed, its static
    // position hangs 1px past the .katex-block scroll container and shows a
    // phantom scrollbar on a formula that fits (KaTeX#3254 family). It is
    // anchored to the formula box and pinned left; the box is clipped to a
    // 1px dot and must take no layout space on any side. Mirrored in the
    // capture host (raster/math-png.ts CAPTURE_HOST_STYLE).
    const katexRule = ruleFor(".viewer-content .katex-display > .katex {");
    expect(katexRule).toContain("position: relative;");
    const mathmlRule = ruleFor(
      ".viewer-content .katex-display > .katex > .katex-mathml {",
    );
    expect(mathmlRule).toContain("left: 0;");
  });
});

describe("CAPTURE_HOST_STYLE mirror (raster/math-png.ts)", () => {
  // The capture host is outside .viewer-content: every tag-space rule must
  // exist there too, or exported math numbers drift from the viewer. The
  // host style is all-math, so its rules are a subset of markdown.css's.
  it("declares the same rule bodies as markdown.css", () => {
    const viewerBodies = new Set(rulesOf(flat).map((r) => r.body));
    // Capture-only layout rules (not viewer tag-space rules) are explicit.
    const captureOnly: Record<string, string> = {
      "[data-compact-display] .katex-display": "margin: 0;",
    };
    for (const rule of rulesOf(CAPTURE_HOST_STYLE)) {
      // The font-size rule is injected by extensions/katex/styles.ts, not
      // markdown.css — everything else must match a viewer rule body.
      if (rule.selector === ".katex") {
        expect(rule.body).toContain("var(--katex-font-scale, 1)");
        continue;
      }
      if (rule.selector in captureOnly) {
        expect(rule.body).toBe(captureOnly[rule.selector]);
        continue;
      }
      expect(
        viewerBodies.has(rule.body),
        `capture rule not mirrored in markdown.css: ${rule.selector} { ${rule.body} }`,
      ).toBe(true);
    }
  });

  it("mirrors pair-mode and hug-cell static tag rules", () => {
    const rules = rulesOf(CAPTURE_HOST_STYLE);
    expect(rules).toContainEqual({
      selector: ".katex-pair .katex-display > .katex > .katex-html > .tag",
      body: "position: static;",
    });
    expect(rules).toContainEqual({
      selector: "[data-hug-tag] .katex-display > .katex > .katex-html > .tag",
      body: "position: static;",
    });
  });

  it("keys its rules on the data-align/data-tag wrapper attributes", () => {
    expect(CAPTURE_HOST_STYLE).toContain(
      '[data-align="right"] .katex-display > .katex { text-align: right; }',
    );
    expect(CAPTURE_HOST_STYLE).toContain(
      '[data-align="left"] .katex-display.fleqn > .katex { padding-left: 0; }',
    );
    expect(CAPTURE_HOST_STYLE).toContain("margin-left: auto;");
    expect(CAPTURE_HOST_STYLE).toContain("margin-right: auto;");
    expect(CAPTURE_HOST_STYLE).not.toContain("left: -2em;");
  });
});
