// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { generateTypst } from "../typst/generate";
import {
  DEFAULT_THEME,
  buildPreamble,
  sampleTheme,
  type ThemeSample,
} from "../typst/theme";

/** A sparse viewer with a theme stylesheet — no blockquote/code/etc. */
function mountViewer(css: string): HTMLElement {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  const viewer = document.createElement("div");
  viewer.id = "viewer-content";
  document.body.appendChild(viewer);
  return viewer;
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
});

describe("sampleTheme", () => {
  it("samples every rule target through the probe even in sparse documents", () => {
    // The document contains nothing but the viewer — no h1, no code, no
    // blockquote. The probe supplies all targets.
    const viewer = mountViewer(`
      #viewer-content { background-color: rgb(13, 17, 23); }
      #viewer-content p { color: rgb(201, 209, 217); font-size: 15px; }
      #viewer-content a { color: rgb(88, 166, 255); }
      #viewer-content h1 { font-size: 30px; color: rgb(255, 255, 255); }
      #viewer-content h2 { font-size: 24px; color: rgb(240, 246, 252); }
      #viewer-content code { color: rgb(255, 123, 114); background-color: rgba(110, 118, 129, 0.4); }
      #viewer-content pre { background-color: rgb(22, 27, 34); }
      #viewer-content pre code { color: rgb(201, 209, 217); }
      #viewer-content blockquote p { color: rgb(139, 148, 158); }
      #viewer-content hr { border-top: 1px solid rgb(48, 54, 61); }
    `);
    const sample = sampleTheme(viewer);
    expect(sample.pageFill).toBe("rgb(13, 17, 23)");
    expect(sample.textFill).toBe("rgb(201, 209, 217)");
    expect(sample.textSizePx).toBe(15);
    expect(sample.linkFill).toBe("rgb(88, 166, 255)");
    expect(sample.headingSizesPx[0]).toBe(30);
    expect(sample.headingFills[1]).toBe("rgb(240, 246, 252)");
    expect(sample.codeInlineColor).toBe("rgb(255, 123, 114)");
    expect(sample.codeBlockFill).toBe("rgb(22, 27, 34)");
    expect(sample.quoteFill).toBe("rgb(139, 148, 158)");
    expect(sample.hrStroke).toBe("rgb(48, 54, 61)");
  });

  it("samples the .hljs token palette through probe spans", () => {
    const viewer = mountViewer(
      "#viewer-content { color: rgb(201, 209, 217); }\n" +
        "#viewer-content code.hljs .hljs-keyword { color: rgb(255, 123, 114); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.hljsColors["hljs-keyword"]).toBe("rgb(255, 123, 114)");
    // Unstyled classes inherit the theme ink — exactly what the viewer
    // does with unstyled .hljs spans (fidelity over palette defaults).
    expect(sample.hljsColors["hljs-string"]).toBe("rgb(201, 209, 217)");
  });

  it("samples the frontmatter card chrome through the probe", () => {
    const viewer = mountViewer(
      "#viewer-content .frontmatter-card { background-color: rgb(22, 27, 34); border-left-color: rgb(48, 54, 61); }\n" +
        "#viewer-content .skill-badge { background-color: rgb(31, 111, 235); color: rgb(255, 255, 255); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.cardFill).toBe("rgb(22, 27, 34)");
    expect(sample.cardBadgeFill).toBe("rgb(31, 111, 235)");
    expect(sample.cardBadgeInk).toBe("rgb(255, 255, 255)");
    expect(sample.cardStroke).toBe("rgb(48, 54, 61)");
  });

  it("samples the table rules and header shading", () => {
    const viewer = mountViewer(
      "#viewer-content table td { border: 2px solid rgb(1, 2, 3); }\n" +
        "#viewer-content table th { background: rgb(9, 8, 7); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.tableStroke).toBe("rgb(1, 2, 3)");
    expect(sample.tableStrokeWidthPx).toBe(2);
    expect(sample.tableHeaderFill).toBe("rgb(9, 8, 7)");
  });

  it("samples compound hljs classes through real CSS selectors", () => {
    const viewer = mountViewer(
      "#viewer-content .hljs-title.function_ { color: rgb(1, 2, 3); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.hljsColors["hljs-title.function_"]).toBe("rgb(1, 2, 3)");
  });

  it("samples the viewer's body/code font stacks", () => {
    const viewer = mountViewer(
      "#viewer-content p { font-family: Cantarell, sans-serif; }\n" +
        '#viewer-content pre code { font-family: "DejaVu Sans Mono", monospace; }',
    );
    const sample = sampleTheme(viewer);
    expect(sample.bodyFont).toContain("Cantarell");
    expect(sample.codeFont).toContain("DejaVu Sans Mono");
  });

  it("samples heading rules and emits show-rule lines", () => {
    const viewer = mountViewer(
      "#viewer-content h1 { border-bottom: 2px solid rgb(4, 5, 6); }",
    );
    const sample = sampleTheme(viewer);
    expect(sample.headingBorders[0]).toEqual({
      color: "rgb(4, 5, 6)",
      widthPx: 2,
    });
    const preamble = buildPreamble(sample);
    expect(preamble).toContain(
      "#show heading.where(level: 1): it => [#it#v(0.35em)#line(",
    );
    expect(preamble).toContain("stroke: 1.50pt + rgb(4, 5, 6)");
  });

  it("emits the emph show rule with an interpolated body", () => {
    // `[it.body]` in the trailing call block renders the literal text
    // "it.body" (that block is markup) — the body must be `#it.body`.
    const preamble = buildPreamble(DEFAULT_THEME);
    expect(preamble).toContain("[#it.body]");
    expect(preamble).not.toContain("[it.body]");
  });

  it("emits a generic-free body font list in the text set rule", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      bodyFont: '"Inter", sans-serif',
    };
    const preamble = buildPreamble(sample);
    // Generics must never reach Typst (they match literally → serif
    // fallback); concrete names are kept as a font list.
    expect(preamble).toContain('#set text(font: ("Inter"), size:');
    expect(preamble).not.toContain("sans-serif");
  });

  it("removes the probe afterwards", () => {
    const viewer = mountViewer("");
    sampleTheme(viewer);
    expect(viewer.children).toHaveLength(0);
  });

  it("falls back to the body background and defaults without a viewer", () => {
    document.body.style.backgroundColor = "rgb(1, 2, 3)";
    const sample = sampleTheme();
    expect(sample.pageFill).toBe("rgb(1, 2, 3)");
    // jsdom resolves the UA default ink to rgb() notation — same color.
    expect(sample.textFill).toBe("rgb(0, 0, 0)");
    expect(sample.textSizePx).toBe(DEFAULT_THEME.textSizePx);
  });

  it("keeps transparent code backgrounds as transparent", () => {
    const viewer = mountViewer("");
    expect(sampleTheme(viewer).codeBlockFill).toBe("rgba(0, 0, 0, 0)");
  });
});

describe("buildPreamble", () => {
  it("pins A4/10mm and paints the page fill full-bleed", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      pageFill: "rgb(13, 17, 23)",
      textFill: "rgb(201, 209, 217)",
      textSizePx: 16,
    };
    const preamble = buildPreamble(sample);
    expect(preamble).toContain(
      '#set page(paper: "a4", margin: 10mm, fill: rgb(13, 17, 23))',
    );
    expect(preamble).toContain(
      "#set text(size: 12.00pt, fill: rgb(201, 209, 217))",
    );
  });

  it("emits heading, code, quote, link and hr rules", () => {
    const sample: ThemeSample = {
      ...DEFAULT_THEME,
      linkFill: "rgb(88, 166, 255)",
      headingSizesPx: [30, 24, 20, 17, 15, 13],
      headingFills: Array(6).fill("rgb(240, 246, 252)"),
      codeInlineFill: "rgba(110, 118, 129, 0.4)",
      codeBlockFill: "rgb(22, 27, 34)",
      quoteFill: "rgb(139, 148, 158)",
      hrStroke: "rgb(48, 54, 61)",
    };
    const preamble = buildPreamble(sample);
    expect(preamble).toContain("#show link: set text(fill: rgb(88, 166, 255))");
    expect(preamble).toContain(
      "#show heading.where(level: 1): set text(size: 22.50pt, fill: rgb(240, 246, 252))",
    );
    expect(preamble).toContain("fill: rgb(110, 118, 129, 40%)");
    expect(preamble).toContain("#show raw.where(block: true): it => block(");
    expect(preamble).toContain(
      "#show quote.where(block: true): set text(fill: rgb(139, 148, 158))",
    );
    expect(preamble).toContain("#set line(stroke: rgb(48, 54, 61))");
  });

  it("omits rules for transparent colors", () => {
    const preamble = buildPreamble(DEFAULT_THEME);
    expect(preamble).not.toContain("raw.where(block: false): it => box");
    expect(preamble).not.toContain("raw.where(block: true): it => block");
  });
});

describe("generateTypst preamble composition", () => {
  it("prefixes the preamble to the body", async () => {
    const doc = await generateTypst([], { preamble: "#set page(fill: red)" });
    expect(doc.main).toBe("#set page(fill: red)\n\n");
  });
});
