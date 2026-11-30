import { beforeEach, describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";
import katex from "katex";
import vscodeKatex from "@vscode/markdown-it-katex";
import mathBracketsPlugin from "$lib/utils/math-brackets";
import { generateTypst } from "../typst/generate";
import {
  KATEX_EM_FACTOR,
  clearMathCache,
  mathTargetFontSizePx,
} from "../typst/math";
import { inlineMathShiftPx } from "../dimensions";
import { TYPST_PAGE_CONTENT_WIDTH_PX, pxToPt } from "../typst/geometry";

// Mock the rasterizer so tests don't need a DOM/canvas (odt.test.ts
// pattern). Default geometry: 32×16 logical px.
const { mockRenderMathToPng } = vi.hoisted(() => ({
  mockRenderMathToPng: vi.fn<
    (opts: Record<string, unknown>) => Promise<{
      png: Uint8Array;
      widthPx: number;
      heightPx: number;
    }>
  >(async () => ({
    png: new Uint8Array([1, 2, 3]),
    widthPx: 32,
    heightPx: 16,
  })),
}));
vi.mock("../math-render", () => ({
  renderMathToPng: mockRenderMathToPng,
  MATH_HOST_WIDTH_PX: 600,
}));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));

const md = new MarkdownIt({ html: true })
  .use(vscodeKatex, { katex, enableBareBlocks: true, enableFencedBlocks: true })
  .use(mathBracketsPlugin);

beforeEach(() => {
  clearMathCache();
  mockRenderMathToPng.mockClear();
  mockRenderMathToPng.mockImplementation(async () => ({
    png: new Uint8Array([1, 2, 3]),
    widthPx: 32,
    heightPx: 16,
  }));
});

describe("math rasterization contract", () => {
  it("passes ink color, explicit scale, and trimToInk: false", async () => {
    await generateTypst(md.parse("$x^2$", {}), {
      math: { color: "rgb(201, 209, 217)", bodyTextSizePx: 15 },
    });
    expect(mockRenderMathToPng).toHaveBeenCalledWith({
      tex: "x^2",
      displayMode: false,
      resolution: 2,
      targetFontSize: 15 / KATEX_EM_FACTOR,
      trimToInk: false,
      color: "rgb(201, 209, 217)",
    });
  });

  it("targets display math at the page content width (tag right-margin)", async () => {
    await generateTypst(md.parse("$$E$$", {}));
    expect(mockRenderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({
        displayMode: true,
        layoutWidthPx: TYPST_PAGE_CONTENT_WIDTH_PX,
      }),
    );
  });

  it("does not pass layoutWidthPx for inline math", async () => {
    await generateTypst(md.parse("$x$", {}));
    const [opts] = mockRenderMathToPng.mock.calls[0];
    expect(opts).not.toHaveProperty("layoutWidthPx");
  });

  it("sizes the KaTeX base so raster math matches the body text", () => {
    expect(mathTargetFontSizePx(12.1)).toBeCloseTo(10);
  });
});

describe("math markup", () => {
  it("emits inline math as a baseline-shifted box at natural size", async () => {
    const doc = await generateTypst(md.parse("$x^2$", {}));
    // 16px frame → baseline 3px = 2.25pt (the DOCX calibration);
    // 32×16 logical px → 24×12pt.
    expect(doc.main).toBe(
      '#box(baseline: 2.25pt, image("math0.png", width: 24.00pt, height: 12.00pt, alt: "x^2"))',
    );
    expect(pxToPt(inlineMathShiftPx(16))).toBe(2.25);
  });

  it("emits display math centered with width-only sizing", async () => {
    const doc = await generateTypst(md.parse("$$E = mc^2$$", {}));
    expect(doc.main).toBe(
      '#align(center, image("math0.png", width: 24.00pt, alt: "E = mc^2"))',
    );
  });

  it("routes ```math fences through the display math embed", async () => {
    const doc = await generateTypst(md.parse("```math\nx^2\n```", {}));
    expect(doc.main).toBe(
      '#align(center, image("math0.png", width: 24.00pt, alt: "x^2"))',
    );
  });

  it("clamps display math wider than the page content width", async () => {
    mockRenderMathToPng.mockImplementation(async () => ({
      png: new Uint8Array([1]),
      widthPx: 1000,
      heightPx: 100,
    }));
    const doc = await generateTypst(md.parse("$$wide$$", {}));
    expect(doc.main).toContain(
      `width: ${pxToPt(TYPST_PAGE_CONTENT_WIDTH_PX).toFixed(2)}pt`,
    );
  });
});

describe("math caching", () => {
  it("repeated formulas share one capture and one asset", async () => {
    const doc = await generateTypst(md.parse("$x$ and $x$ and $x$", {}));
    expect(mockRenderMathToPng).toHaveBeenCalledTimes(1);
    expect(doc.assets).toHaveLength(1);
    expect(doc.main.match(/math0\.png/g)).toHaveLength(3);
  });

  it("caches per ink color (different themes re-rasterize)", async () => {
    await generateTypst(md.parse("$x$", {}), {
      math: { color: "rgb(1, 2, 3)" },
    });
    await generateTypst(md.parse("$x$", {}), {
      math: { color: "rgb(9, 9, 9)" },
    });
    expect(mockRenderMathToPng).toHaveBeenCalledTimes(2);
  });
});
