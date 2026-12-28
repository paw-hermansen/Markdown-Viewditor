import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";
import katex from "katex";
import vscodeKatex from "@vscode/markdown-it-katex";
import mathBracketsPlugin from "$lib/extensions/katex/math-brackets";
import { generateTypst } from "../typst/generate";
import { clearMathCache, mathTargetFontSizePx } from "../typst/math";
import { registerExtensionSchema } from "$lib/extensions/registry";
import { KATEX_OPTIONS_SCHEMA } from "$lib/extensions/katex";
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
  warmMathRasterCache: vi.fn(async () => undefined),
  clearMathRasterCache: vi.fn(),
  MATH_HOST_WIDTH_PX: 600,
}));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));

const md = new MarkdownIt({ html: true })
  .use(vscodeKatex, { katex, enableBareBlocks: true, enableFencedBlocks: true })
  .use(mathBracketsPlugin);

beforeAll(() => {
  // Directive parsing needs the extension schema registered (production
  // gets this from registerBuiltinExtensions at startup).
  registerExtensionSchema("math", KATEX_OPTIONS_SCHEMA);
});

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
    expect(mockRenderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({
        tex: "x^2",
        displayMode: false,
        resolution: 2,
        targetFontSize: 15,
        trimToInk: false,
        color: "rgb(201, 209, 217)",
      }),
    );
    const [opts] = mockRenderMathToPng.mock.calls[0];
    expect(opts.fontsize).toBeUndefined();
    expect(opts.leqno).toBeFalsy();
  });

  it("targets display math at the page content width (tag right-margin)", async () => {
    await generateTypst(md.parse("$$E$$", {}));
    expect(mockRenderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({
        displayMode: true,
        layoutWidthPx: TYPST_PAGE_CONTENT_WIDTH_PX,
        intrinsicDisplay: "auto",
        compactDisplay: true,
      }),
    );
  });

  it("does not pass display-only options for inline math", async () => {
    await generateTypst(md.parse("$x$", {}));
    const [opts] = mockRenderMathToPng.mock.calls[0];
    expect(opts).not.toHaveProperty("layoutWidthPx");
    expect(opts).not.toHaveProperty("intrinsicDisplay");
    expect(opts).not.toHaveProperty("compactDisplay");
  });

  it("passes fontsize/leqno/fleqn from fence attributes", async () => {
    await generateTypst(
      md.parse("```math {fontsize=2.0 leqno fleqn}\nx\n```", {}),
    );
    expect(mockRenderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({ fontsize: 2, leqno: true, fleqn: true }),
    );
  });

  it("passes align from fence attributes and directives", async () => {
    await generateTypst(md.parse("```math {align=right}\nx\n```", {}));
    expect(mockRenderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({ align: "right", displayMode: true }),
    );
    const src = "<!-- math: align=left -->\n\n$$y$$";
    await generateTypst(md.parse(src, {}), { markdown: src });
    expect(mockRenderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({ align: "left" }),
    );
  });

  it("passes math directives at the formula's source line", async () => {
    const src = "<!-- math: leqno fontsize=1.3 -->\n\n$$x$$";
    await generateTypst(md.parse(src, {}), { markdown: src });
    expect(mockRenderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({
        leqno: true,
        fontsize: 1.3,
        displayMode: true,
      }),
    );
  });

  it("fence attributes override the active directive", async () => {
    const src = "<!-- math: fontsize=1.5 -->\n\n```math {fontsize=2.0}\nx\n```";
    await generateTypst(md.parse(src, {}), { markdown: src });
    expect(mockRenderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({ fontsize: 2 }),
    );
  });

  it("caches per math option set (leqno changes the bitmap)", async () => {
    await generateTypst(md.parse("$$x$$", {}));
    const src = "<!-- math: leqno -->\n\n$$x$$";
    await generateTypst(md.parse(src, {}), { markdown: src });
    expect(mockRenderMathToPng).toHaveBeenCalledTimes(2);
  });

  it("caches per math alignment (align=right changes the bitmap)", async () => {
    await generateTypst(md.parse("$$x$$", {}));
    await generateTypst(md.parse("```math {align=right}\nx\n```", {}));
    expect(mockRenderMathToPng).toHaveBeenCalledTimes(2);
  });

  it("targets the viewer's math size (KaTeX's 1.21em does the rest)", () => {
    // Viewer parity: the displayed KaTeX base is 1.21 × targetFontSize,
    // and the viewer's is 1.21 × body — so the target IS the body size.
    expect(mathTargetFontSizePx(16)).toBe(16);
    expect(mathTargetFontSizePx(15)).toBe(15);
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

  it("emits display math aligned per the align option", async () => {
    const doc = await generateTypst(
      md.parse("```math {align=right}\nE = mc^2\n```", {}),
    );
    expect(doc.main).toBe(
      '#align(right, image("math0.png", width: 24.00pt, alt: "E = mc^2"))',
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
