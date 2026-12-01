import { describe, expect, it, vi } from "vitest";
import { HLJS_COLORS, hljsToSpans } from "../highlight";
import { createBuildContext } from "../typst/context";
import { renderCodeBlock } from "../typst/highlight";

// The mock treats its input as already-highlighted HTML, so tests craft
// hljs span markup directly (and hljsToSpans' parsing is what's exercised).
vi.mock("highlight.js", () => ({
  default: {
    highlight: (code: string) => ({ value: code }),
    highlightAuto: (code: string) => ({ value: code }),
  },
}));

const HIGHLIGHTED = '<span class="hljs-keyword">fn</span> main';

describe("hljsToSpans colorMap parameterization", () => {
  it("uses the given map (the typeset PDF passes theme colors)", () => {
    expect(
      hljsToSpans(HIGHLIGHTED, "rs", { "hljs-keyword": "#111111" }),
    ).toEqual([
      { text: "fn", color: "#111111" },
      { text: " main", color: null },
    ]);
  });

  it("resolves multi-class spans by their selector-shaped key", () => {
    // highlight.js emits `class="hljs-title function_"`; palettes key the
    // compound selector. Raw-attribute matching lost these colors.
    expect(
      hljsToSpans('<span class="hljs-title function_">greet</span>', "js", {
        "hljs-title.function_": "#6f42c1",
      }),
    ).toEqual([{ text: "greet", color: "#6f42c1" }]);
  });

  it("inherits the parent span's color when the inner span has no rule", () => {
    expect(
      hljsToSpans(
        '<span class="hljs-meta"><span class="hljs-unknown">x</span></span>',
        "js",
        { "hljs-meta": "#005cc5" },
      ),
    ).toEqual([{ text: "x", color: "#005cc5" }]);
  });

  it("defaults to the printer-friendly palette (ODT/DOCX contract)", () => {
    expect(hljsToSpans(HIGHLIGHTED, "rs")).toEqual([
      { text: "fn", color: HLJS_COLORS["hljs-keyword"] },
      { text: " main", color: null },
    ]);
    expect(HLJS_COLORS["hljs-keyword"]).toBe("#d73a49");
  });
});

describe("renderCodeBlock", () => {
  const ctx = createBuildContext({
    codeBlockColor: "#c9d1d9",
    codeBlockFill: "#161b22",
    hljsColors: { "hljs-keyword": "#ff7b72", "hljs-string": "#a5d6ff" },
  });

  it("emits a mono block with per-token theme colors and string literals", () => {
    expect(
      renderCodeBlock('<span class="hljs-keyword">fn</span> main', "rs", ctx),
    ).toBe(
      '#block(fill: rgb("#161b22"), inset: 8pt, radius: 4pt, width: 100%)[\n' +
        '  #text(font: ("DejaVu Sans Mono"), size: 0.9em, fill: rgb("#c9d1d9"))[\n' +
        '    #text(fill: rgb("#ff7b72"))[#"fn"]#" main"\n' +
        "  ]\n" +
        "]",
    );
  });

  it("preserves indentation and joins lines with #linebreak()", () => {
    const out = renderCodeBlock(
      '<span class="hljs-keyword">if</span> x:\n\t<span class="hljs-string">"a  b"</span>',
      "py",
      ctx,
    );
    expect(out).toContain('#"if"');
    expect(out).toContain('#"\\t"'.replace("\\t", "\t"));
    // The double space inside the token survives (the whitespace contract).
    expect(out).toContain("a  b");
    expect(out).toContain("#linebreak()");
  });

  it("omits transparent block fills and neutral inks", () => {
    const plain = createBuildContext();
    const out = renderCodeBlock("x = 1", "", plain);
    expect(out).toContain("#block(inset: 8pt, radius: 4pt, width: 100%)");
    expect(out).toContain('fill: rgb("#000000")');
    expect(out).not.toContain("#block(fill:");
  });

  it("drops trailing blank lines from fence content", () => {
    const out = renderCodeBlock("x\n\n\n", "", ctx);
    expect(out).toContain(`#"x"`);
    expect(out.match(/#linebreak\(\)/g)).toBeNull();
  });
});
