import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRenderMermaidSvgForExport,
  mockRenderSmilesSvg,
  mockRenderVegaLiteSvgForExport,
  mockEnsureSmilesLoaded,
  mockEnsureVegaLoaded,
  mockRasterizeSvg,
  mockRenderMathToPng,
} = vi.hoisted(() => ({
  mockRenderMermaidSvgForExport: vi.fn(),
  mockRenderSmilesSvg: vi.fn(),
  mockRenderVegaLiteSvgForExport: vi.fn(),
  mockEnsureSmilesLoaded: vi.fn(async () => undefined),
  mockEnsureVegaLoaded: vi.fn(async () => undefined),
  mockRasterizeSvg: vi.fn(async () => new Uint8Array([1, 2, 3])),
  mockRenderMathToPng: vi.fn(async (opts: { layoutWidthPx?: number }) => ({
    png: new Uint8Array([1, 2, 3]),
    widthPx: 32,
    heightPx: 16,
    layoutWidthPx: opts.layoutWidthPx,
  })),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("highlight.js", () => ({
  default: {
    highlight: vi.fn((code: string) => ({ value: code })),
    highlightAuto: vi.fn((code: string) => ({ value: code })),
  },
}));
vi.mock("../svg-rasterize", () => ({
  rasterizeSvg: mockRasterizeSvg,
}));
vi.mock("../math-render", async (importOriginal) => {
  const original = await importOriginal<typeof import("../math-render")>();
  return {
    ...original,
    renderMathToPng: mockRenderMathToPng,
    MATH_HOST_WIDTH_PX: 600,
  };
});
vi.mock("$lib/extensions/mermaid/renderer", () => ({
  renderMermaidSvgForExport: mockRenderMermaidSvgForExport,
}));
vi.mock("$lib/extensions/smiles/renderer", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("$lib/extensions/smiles/renderer")>();
  return {
    ...original,
    ensureSmilesLoaded: mockEnsureSmilesLoaded,
    renderSmilesSvg: mockRenderSmilesSvg,
  };
});
vi.mock("$lib/extensions/vega-lite/renderer", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("$lib/extensions/vega-lite/renderer")>();
  return {
    ...original,
    ensureVegaLoaded: mockEnsureVegaLoaded,
    renderVegaLiteSvgForExport: mockRenderVegaLiteSvgForExport,
  };
});

import { exportToZip as exportOdt, zipText as odtText } from "./odt-harness";
import { exportToZip as exportDocx, zipText as docxText } from "./docx-harness";

const USER_EXAMPLE = [
  "::: {cols=auto}",
  "```smiles",
  "CC(=O)O",
  "```",
  "|||",
  "```mermaid",
  "graph LR",
  "    A[Start] --> B[End]",
  "```",
  "|||",
  "```vega-lite",
  '{"mark":"bar"}',
  "```",
  "|||",
  "```math",
  "x^2",
  "```",
  ":::",
].join("\n");

const SMILES_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" viewBox="0 0 80 40"></svg>';
const MERMAID_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160"></svg>';
const VEGA_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="140" viewBox="0 0 220 140"></svg>';

function odtFrameWidths(xml: string): number[] {
  return [...xml.matchAll(/svg:width="([\d.]+)in"/g)].map(
    (m) => parseFloat(m[1]) * 96,
  );
}

function docxFrameWidths(xml: string): number[] {
  return [...xml.matchAll(/<wp:extent cx="(\d+)" cy="\d+"/g)].map(
    (m) => parseInt(m[1], 10) / 9525,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRenderSmilesSvg.mockResolvedValue(SMILES_SVG);
  mockRenderMermaidSvgForExport.mockResolvedValue(MERMAID_SVG);
  mockRenderVegaLiteSvgForExport.mockResolvedValue({
    svg: VEGA_SVG,
    warnings: [],
  });
});

async function odtContent(
  src: string,
  options?: Record<string, unknown>,
): Promise<string> {
  return odtText(
    await exportOdt(src, { plugins: ["layout", "math"], options }),
    "content.xml",
  );
}

async function docxContent(
  src: string,
  options?: Record<string, unknown>,
): Promise<string> {
  return docxText(
    await exportDocx(src, { plugins: ["layout", "math"], options }),
    "word/document.xml",
  );
}

describe("layout export sizing regressions", () => {
  it("sizes ODT diagrams and raster math from their real content in cols=auto", async () => {
    const xml = await odtContent(USER_EXAMPLE, {
      "odt.rasterizeMath": true,
    });
    const widths = odtFrameWidths(xml);
    // Page-space natural widths: SMILES 80, Mermaid 320·600/800 = 240,
    // Vega 220·600/800 = 165, math mock 32. The row fits the 600px page.
    expect(widths).toHaveLength(4);
    expect(widths[0]).toBeCloseTo(80, 0);
    expect(widths[1]).toBeCloseTo(240, 0);
    expect(widths[2]).toBeCloseTo(165, 0);
    expect(widths[3]).toBeCloseTo(32, 0);
  });

  it("keeps the same ODT geometry when diagrams are rasterized", async () => {
    const vector = odtFrameWidths(
      await odtContent(USER_EXAMPLE, { "odt.rasterizeMath": true }),
    );
    const raster = odtFrameWidths(
      await odtContent(USER_EXAMPLE, {
        "odt.rasterizeSvg": true,
        "odt.rasterizeMath": true,
      }),
    );
    expect(raster).toHaveLength(vector.length);
    raster.forEach((width, i) => expect(width).toBeCloseTo(vector[i], 0));
    expect(raster[1]).toBeCloseTo(240, 0);
  });

  it("does not pass a padding-sized layout width to ODT raster math", async () => {
    await odtContent(USER_EXAMPLE, { "odt.rasterizeMath": true });
    const call = mockRenderMathToPng.mock.calls.at(-1)?.[0];
    expect(call?.layoutWidthPx).toBeGreaterThanOrEqual(24);
  });

  it("sizes DOCX diagrams and raster math from their real content in cols=auto", async () => {
    const xml = await docxContent(USER_EXAMPLE, {
      "docx.rasterizeMath": true,
      "docx.rasterizeSvg": false,
    });
    const widths = docxFrameWidths(xml);
    // Page-space natural widths at the 642.5px DOCX content width:
    // SMILES 80, Mermaid 320·642.5/800 ≈ 257, Vega 220·642.5/800 ≈ 176.7,
    // math mock 32.
    expect(widths).toHaveLength(4);
    expect(widths[0]).toBeCloseTo(80, 0);
    expect(widths[1]).toBeCloseTo((320 * (9638 / 15)) / 800, 0);
    expect(widths[2]).toBeCloseTo((220 * (9638 / 15)) / 800, 0);
    expect(widths[3]).toBeCloseTo(32, 0);
  });

  it("keeps the same DOCX geometry when diagrams are rasterized", async () => {
    const vector = docxFrameWidths(
      await docxContent(USER_EXAMPLE, {
        "docx.rasterizeMath": true,
        "docx.rasterizeSvg": false,
      }),
    );
    const raster = docxFrameWidths(
      await docxContent(USER_EXAMPLE, {
        "docx.rasterizeMath": true,
        "docx.rasterizeSvg": true,
      }),
    );
    expect(raster).toHaveLength(vector.length);
    raster.forEach((width, i) => expect(width).toBeCloseTo(vector[i], 0));
    expect(raster[1]).toBeCloseTo((320 * (9638 / 15)) / 800, 0);
  });

  it("does not pass a padding-sized layout width to DOCX raster math", async () => {
    await docxContent(USER_EXAMPLE, { "docx.rasterizeMath": true });
    const call = mockRenderMathToPng.mock.calls.at(-1)?.[0];
    expect(call?.layoutWidthPx).toBeGreaterThanOrEqual(24);
  });

  it("reuses prepared diagram SVGs between measurement and final render", async () => {
    mockRenderMermaidSvgForExport.mockClear();
    await odtContent(USER_EXAMPLE, { "odt.rasterizeMath": true });
    expect(mockRenderMermaidSvgForExport).toHaveBeenCalledTimes(1);
    mockRenderMermaidSvgForExport.mockClear();
    await docxContent(USER_EXAMPLE, { "docx.rasterizeMath": true });
    expect(mockRenderMermaidSvgForExport).toHaveBeenCalledTimes(1);
  });

  it("measures $$ display math in cols=auto cells (native and raster)", async () => {
    const src = "::: {cols=auto}\nleft\n|||\n$$+$$\n|||\nright\n:::";
    const odtColumnWidth = (xml: string, col: number): number => {
      const match = xml.match(
        new RegExp(
          `style:name="LayoutCol_0_${col}"[^>]*>.*?style:column-width="([\\d.]+)in"`,
        ),
      );
      return match ? parseFloat(match[1]) * 96 : 0;
    };
    const docxGridCol = (xml: string, col: number): number => {
      const cols = [...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) =>
        parseInt(m[1], 10),
      );
      return cols[col] ?? 0;
    };

    const odtVector = await odtContent(src);
    expect(odtColumnWidth(odtVector, 1)).toBeGreaterThan(16);
    const odtRaster = await odtContent(src, { "odt.rasterizeMath": true });
    expect(odtColumnWidth(odtRaster, 1)).toBeGreaterThan(16);
    expect(odtFrameWidths(odtRaster)[0]).toBeCloseTo(32, 0);

    const docxVector = await docxContent(src);
    expect(docxGridCol(docxVector, 1)).toBeGreaterThan(240);
    const docxRaster = await docxContent(src, {
      "docx.rasterizeMath": true,
      "docx.rasterizeSvg": false,
    });
    expect(docxGridCol(docxRaster, 1)).toBeGreaterThan(240);
    expect(docxFrameWidths(docxRaster)[0]).toBeCloseTo(32, 0);
  });

  it("measures inline math in a cols=auto cell", async () => {
    const src = "::: {cols=auto}\n$+$\n:::";
    const odt = await odtContent(src, { "odt.rasterizeMath": true });
    const col = odt.match(
      /style:name="LayoutCol_0_0"[^>]*>.*?style:column-width="([\d.]+)in"/,
    );
    expect(parseFloat(col![1]) * 96).toBeGreaterThan(16);
    expect(odtFrameWidths(odt)[0]).toBeCloseTo(32, 0);
  });

  it("shrink-wraps a text cols=auto ODT table with fixed columns", async () => {
    const xml = await odtContent(
      "::: {cols=auto align=center}\nshort\n|||\nmore\n:::",
    );
    expect(xml).not.toContain('table:align="margins"');
    expect(xml).toContain('table:align="center"');
    expect(xml).not.toContain("style:rel-column-width");
    const tableStyle = xml.match(
      /style:name="LayoutTable_0"[^>]*>.*?style:width="([\d.]+)in"/,
    );
    expect(tableStyle).not.toBeNull();
    expect(parseFloat(tableStyle![1])).toBeLessThan(600 / 96);
    // Borderless auto rows use the gap only between cells, not outside.
    expect(xml).toContain('fo:padding-left="0.0000in"');
    expect(xml).toContain('fo:padding-right="0.0000in"');
  });

  it("removes outer cell margins from borderless auto DOCX tables", async () => {
    const xml = await docxContent("::: {cols=auto}\nshort\n|||\nmore\n:::");
    expect(xml).toContain(
      '<w:tcMar><w:top w:w="120" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar>',
    );
    expect(xml).toContain(
      '<w:tcMar><w:top w:w="120" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar>',
    );
  });
});
