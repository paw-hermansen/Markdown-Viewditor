// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";
import { generateTypst } from "../typst/generate";
import { svgRasterFallbackReason } from "../typst/diagrams";
import { computeMermaidFrameDims } from "../dimensions";
import { TYPST_PAGE_CONTENT_WIDTH_PX, pxToPt } from "../typst/geometry";

// Diagram renderers and the SVG rasterizer are mocked; the fence dispatch,
// options merge, sizing math, embed markup, and fallback valve are real.
const FIXTURE_SVG =
  '<svg width="640" height="320" viewBox="0 0 640 320"><g><text x="0" y="10">A</text></g></svg>';

const mocks = vi.hoisted(() => ({
  renderMermaidSvgForTypst: vi.fn(async () => FIXTURE_SVG),
  renderSmilesSvg: vi.fn(() => FIXTURE_SVG),
  resolveSmilesOptions: vi.fn(
    (opts: Record<string, unknown>) =>
      ({ theme: "auto", align: "center", ...opts }) as Record<string, unknown>,
  ),
  ensureSmilesLoaded: vi.fn(async () => undefined),
  renderVegaLiteSvgForTypst: vi.fn(async () => ({
    svg: FIXTURE_SVG,
    warnings: ["chart warning"],
  })),
  ensureVegaLoaded: vi.fn(async () => undefined),
  rasterizeSvg: vi.fn(async () => new Uint8Array([9, 9])),
}));

vi.mock("$lib/extensions/mermaid/renderer", () => ({
  renderMermaidSvgForTypst: mocks.renderMermaidSvgForTypst,
}));
vi.mock("$lib/extensions/smiles/renderer", () => ({
  renderSmilesSvg: mocks.renderSmilesSvg,
  resolveSmilesOptions: mocks.resolveSmilesOptions,
  ensureSmilesLoaded: mocks.ensureSmilesLoaded,
}));
vi.mock("$lib/extensions/vega-lite/renderer", () => ({
  renderVegaLiteSvgForTypst: mocks.renderVegaLiteSvgForTypst,
  ensureVegaLoaded: mocks.ensureVegaLoaded,
}));
vi.mock("$lib/export/svg-rasterize", () => ({
  rasterizeSvg: mocks.rasterizeSvg,
}));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("../highlight", () => ({
  HLJS_COLORS: { "hljs-keyword": "#d73a49" },
  hljsToSpans: (code: string) => [{ text: code, color: null }],
  highlightToLines: (code: string) =>
    code
      .replace(/\n+$/, "")
      .split("\n")
      .map((line) => (line ? [{ text: line, color: null }] : [])),
}));

const md = new MarkdownIt({ html: true });

function frameMermaid(maxWidth: number) {
  return computeMermaidFrameDims({
    pageContentWidthPx: TYPST_PAGE_CONTENT_WIDTH_PX,
    naturalWidthPx: 640,
    naturalHeightPx: 320,
    maxWidth,
    fitToWidth: true,
  });
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
  mocks.renderMermaidSvgForTypst.mockResolvedValue(FIXTURE_SVG);
  mocks.renderSmilesSvg.mockReturnValue(FIXTURE_SVG);
  mocks.renderVegaLiteSvgForTypst.mockResolvedValue({
    svg: FIXTURE_SVG,
    warnings: ["chart warning"],
  });
  mocks.rasterizeSvg.mockResolvedValue(new Uint8Array([9, 9]));
});

describe("mermaid fences", () => {
  it("embeds the themed SVG as a page-fitted, unbreakable block", async () => {
    const doc = await generateTypst(
      md.parse("```mermaid\ngraph LR; A-->B\n```", {}),
    );
    const frame = frameMermaid(800);
    expect(doc.main).toBe(
      `#align(center, block(breakable: false, image("image0.svg", width: ${pxToPt(frame.frameWidthPx).toFixed(2)}pt, height: ${pxToPt(frame.frameHeightPx).toFixed(2)}pt, alt: "mermaid diagram")))`,
    );
    expect(doc.assets[0].name).toBe("image0.svg");
  });

  it("honors maxWidth sizing (never width: 100%)", async () => {
    const doc = await generateTypst(
      md.parse("```mermaid {maxWidth=320}\ngraph LR; A-->B\n```", {}),
    );
    const frame = frameMermaid(320);
    expect(doc.main).toContain(
      `width: ${pxToPt(frame.frameWidthPx).toFixed(2)}pt`,
    );
    expect(doc.main).not.toContain("100%");
  });

  it("renders the styled error block when rendering fails", async () => {
    mocks.renderMermaidSvgForTypst.mockRejectedValue(new Error("boom"));
    const doc = await generateTypst(md.parse("```mermaid\ngraph LR\n```", {}));
    // The viewer's .mermaid-error look: red source in a red frame with the
    // message beneath — not a plain code block.
    expect(doc.main).toContain("#block(stroke: 1pt + rgb(204, 0, 0)");
    expect(doc.main).toContain('font: ("DejaVu Sans Mono")');
    expect(doc.main).toContain('#"graph LR"');
    expect(doc.main).toContain('#"Mermaid rendering failed"');
    expect(doc.main).not.toContain("block: true");
    expect(doc.warnings.join("\n")).toContain("rendered as an error block");
  });

  it("includes the failure message for SMILES and Vega-Lite error blocks", async () => {
    mocks.renderVegaLiteSvgForTypst.mockRejectedValue(new Error("bad spec"));
    const doc = await generateTypst(md.parse("```vega-lite\n{}\n```", {}));
    expect(doc.main).toContain('#"Vega-Lite rendering failed: bad spec"');
  });

  it("escapes source text inside the error block", async () => {
    mocks.renderMermaidSvgForTypst.mockRejectedValue(new Error("x"));
    const doc = await generateTypst(md.parse('```mermaid\nA["q"]\n```', {}));
    expect(doc.main).toContain('#"A[\\"q\\"]"');
  });

  it("renders mermaid {source} as outlined code, never a diagram or error block", async () => {
    const doc = await generateTypst(
      md.parse("```mermaid {source}\ngraph LR; A-->B\n```", {}),
    );
    expect(doc.main).toContain('#"graph LR; A-->B"');
    expect(doc.main).toContain('font: ("DejaVu Sans Mono")');
    expect(doc.main).toContain("#block(inset: 8pt, radius: 4pt, width: 100%)");
    expect(doc.main).not.toContain('image("image0');
    expect(doc.main).not.toContain("#align(");
    expect(doc.main).not.toContain("Mermaid rendering failed");
    expect(mocks.renderMermaidSvgForTypst).not.toHaveBeenCalled();
  });
});

describe("SMILES and Vega-Lite fences", () => {
  it("keeps SMILES theme=auto unforced (viewer theme, not neutral light)", async () => {
    const doc = await generateTypst(md.parse("```smiles\nCCO\n```", {}));
    expect(doc.main).toContain('alt: "SMILES structure"');
    expect(mocks.resolveSmilesOptions).toHaveBeenCalled();
    expect(mocks.renderSmilesSvg).toHaveBeenCalledWith(
      "CCO\n",
      expect.objectContaining({ theme: "auto" }),
    );
  });

  it("renders Vega-Lite with the viewer theme and propagates warnings", async () => {
    const doc = await generateTypst(md.parse("```vega-lite\n{}\n```", {}));
    expect(doc.main).toContain('alt: "Vega-Lite chart"');
    expect(mocks.renderVegaLiteSvgForTypst).toHaveBeenCalledWith(
      "{}\n",
      // The adaptive voices follow the viewer theme in the theme-capable
      // typeset PDF; `auto` is a deprecated alias for `quiet`.
      expect.objectContaining({ theme: "quiet" }),
      null,
    );
    expect(doc.warnings).toContain("chart warning");
  });

  it("renders smiles/vega-lite {source} fences as code without diagram renderers", async () => {
    for (const [lang, body] of [
      ["smiles", "CCO"],
      ["vega-lite", "{}\n"],
    ] as const) {
      const doc = await generateTypst(
        md.parse(`\`\`\`${lang} {source}\n${body}\`\`\``, {}),
      );
      expect(doc.main).toContain("#block(inset: 8pt, radius: 4pt");
      expect(doc.main).not.toContain("#align(");
      expect(doc.main).not.toContain('image("image0');
      expect(doc.warnings).toEqual([]);
    }
    expect(mocks.renderSmilesSvg).not.toHaveBeenCalled();
    expect(mocks.ensureSmilesLoaded).not.toHaveBeenCalled();
    expect(mocks.renderVegaLiteSvgForTypst).not.toHaveBeenCalled();
    expect(mocks.ensureVegaLoaded).not.toHaveBeenCalled();
  });
});

describe("PNG fallback valve", () => {
  it("rasterizes off-profile SVGs with rasterizeSvg + warning", async () => {
    mocks.renderMermaidSvgForTypst.mockResolvedValue(
      '<svg width="640" height="320" viewBox="0 0 640 320"><foreignObject /></svg>',
    );
    const doc = await generateTypst(md.parse("```mermaid\ngraph LR\n```", {}));
    const frame = frameMermaid(800);
    expect(doc.main).toContain('image("image0.png"');
    expect(doc.assets[0].name).toBe("image0.png");
    expect(doc.warnings.join("\n")).toContain(
      "embedded as PNG (contains foreignObject)",
    );
    expect(mocks.rasterizeSvg).toHaveBeenCalledWith(
      expect.stringContaining("foreignObject"),
      Math.round(frame.frameWidthPx),
      Math.round(frame.frameHeightPx),
      2,
    );
  });

  it("keeps vector SVG when the fallback rasterization fails", async () => {
    mocks.renderMermaidSvgForTypst.mockResolvedValue(
      '<svg width="640" height="320" viewBox="0 0 640 320"><foreignObject /></svg>',
    );
    mocks.rasterizeSvg.mockRejectedValue(new Error("no raster"));
    const doc = await generateTypst(md.parse("```mermaid\ngraph LR\n```", {}));
    expect(doc.main).toContain('image("image0.svg"');
    expect(doc.warnings.join("\n")).toContain("PNG fallback failed");
  });

  it("classifies SVGs against the Typst-safe profile", () => {
    expect(svgRasterFallbackReason(FIXTURE_SVG)).toBeNull();
    expect(
      svgRasterFallbackReason(FIXTURE_SVG.replace("<g>", '<g href="#x">')),
    ).toBeNull();
    expect(svgRasterFallbackReason("<svg><foreignObject /></svg>")).toBe(
      "contains foreignObject",
    );
    expect(
      svgRasterFallbackReason('<svg><image href="https://x/y.png" /></svg>'),
    ).toBe("references external resources");
  });
});

describe("non-diagram fences", () => {
  it("still emit highlighted code blocks", async () => {
    const doc = await generateTypst(md.parse("```python\nprint(1)\n```", {}));
    expect(doc.main).toContain('#"print(1)"');
    expect(doc.main).toContain('font: ("DejaVu Sans Mono")');
  });
});
