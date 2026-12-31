// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  renderMathToPng: vi.fn(),
  renderMermaidSvgForTypst: vi.fn(),
  renderVegaLiteSvgForTypst: vi.fn(),
  resolveVegaLiteOptions: vi.fn((o: Record<string, unknown>) => o),
  ensureSmilesLoaded: vi.fn(),
  renderSmilesSvg: vi.fn(),
  resolveSmilesOptions: vi.fn((o: Record<string, unknown>) => o),
  rasterizeSvg: vi.fn(),
}));

vi.mock("../math-render", () => ({
  renderMathToPng: mocks.renderMathToPng,
}));
vi.mock("../../extensions/mermaid/export-render", () => ({
  renderMermaidSvgForTypst: mocks.renderMermaidSvgForTypst,
}));
vi.mock("../../extensions/vega-lite/renderer", () => ({
  renderVegaLiteSvgForTypst: mocks.renderVegaLiteSvgForTypst,
}));
vi.mock("../../extensions/vega-lite/schema", () => ({
  resolveVegaLiteOptions: mocks.resolveVegaLiteOptions,
}));
vi.mock("../../extensions/smiles/renderer", () => ({
  ensureSmilesLoaded: mocks.ensureSmilesLoaded,
  renderSmilesSvg: mocks.renderSmilesSvg,
  resolveSmilesOptions: mocks.resolveSmilesOptions,
}));
vi.mock("../svg-rasterize", () => ({
  MAX_RASTER_AXIS_PX: 4096,
  rasterizeSvg: mocks.rasterizeSvg,
}));

import {
  compositePngOnBackground,
  renderVisualPng,
  toDownloadMathOptions,
} from "../visual-png";
import type { VisualSource } from "$lib/utils/visual-source";

function fakePng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

const SVG = '<svg width="100" height="50" viewBox="0 0 100 50"></svg>';

function visual(over: Partial<VisualSource>): VisualSource {
  return {
    id: 0,
    kind: "mermaid",
    source: "graph LR\n A-->B",
    options: {},
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.renderMermaidSvgForTypst.mockResolvedValue(SVG);
  mocks.renderVegaLiteSvgForTypst.mockResolvedValue({ svg: SVG, warnings: [] });
  mocks.renderSmilesSvg.mockReturnValue(SVG);
  mocks.rasterizeSvg.mockResolvedValue(fakePng(100, 50));
});

describe("toDownloadMathOptions", () => {
  it("maps source, resolution, ink, display flags and stored options", () => {
    const opts = toDownloadMathOptions(
      visual({
        kind: "math",
        source: "\\begin{align}a&=b\\\\c&=d\\end{align}",
        options: {
          align: "right",
          leqno: true,
          fleqn: false,
          fontsize: 1.2,
        },
        cellScale: 1.5,
      }),
      { resolution: 3, inkColor: "rgb(230, 237, 243)" },
    );
    expect(opts).toMatchObject({
      tex: "\\begin{align}a&=b\\\\c&=d\\end{align}",
      displayMode: true,
      resolution: 3,
      color: "rgb(230, 237, 243)",
      matchDomInk: true,
      compactDisplay: true,
      intrinsicDisplay: true,
      hugTag: true,
      trimToInk: false,
      align: "right",
      leqno: true,
      fleqn: false,
      fontsize: 1.8,
    });
  });

  it("keeps defaults out of the font multiplier and drops invalid values", () => {
    const opts = toDownloadMathOptions(
      visual({
        kind: "math",
        options: { align: "weird", fontsize: "big" },
      }),
      { resolution: 2, inkColor: "#fff" },
    );
    expect(opts.align).toBeUndefined();
    expect(opts.fontsize).toBeUndefined();
    expect(opts.leqno).toBe(false);
    expect(opts.fleqn).toBe(false);
  });
});

describe("renderVisualPng — math", () => {
  it("renders math and honours the requested resolution", async () => {
    mocks.renderMathToPng.mockResolvedValue({
      png: fakePng(200, 100),
      widthPx: 100,
      heightPx: 50,
    });
    const png = await renderVisualPng(visual({ kind: "math", source: "x^2" }), {
      resolution: 2,
      transparent: true,
      inkColor: "#fff",
      backgroundColor: "#000",
    });
    expect(png).toEqual(fakePng(200, 100));
    expect(mocks.renderMathToPng).toHaveBeenCalledWith(
      expect.objectContaining({ tex: "x^2", resolution: 2, color: "#fff" }),
    );
  });

  it("reports an oversized formula whose effective scale was clamped", async () => {
    mocks.renderMathToPng.mockResolvedValue({
      png: fakePng(100, 50),
      widthPx: 100,
      heightPx: 50,
    });
    await expect(
      renderVisualPng(visual({ kind: "math", source: "x^2" }), {
        resolution: 4,
        transparent: true,
        inkColor: "#fff",
        backgroundColor: "#000",
      }),
    ).rejects.toThrow(/too large to render at 4×/);
  });
});

describe("renderVisualPng — SVG kinds", () => {
  it("renders Mermaid with the pinned width and rasterizes at resolution", async () => {
    const png = await renderVisualPng(
      visual({
        kind: "mermaid",
        options: { align: "left", theme: "auto" },
        renderWidthPx: 512,
      }),
      {
        resolution: 2,
        transparent: true,
        inkColor: "#fff",
        backgroundColor: "#000",
      },
    );
    expect(mocks.renderMermaidSvgForTypst).toHaveBeenCalledWith(
      "graph LR\n A-->B",
      { align: "left", theme: "auto" },
      512,
    );
    expect(mocks.rasterizeSvg).toHaveBeenCalledWith(SVG, 100, 50, 2);
    expect(png).toEqual(fakePng(100, 50));
  });

  it("renders Vega-Lite with the stored file base and resolved options", async () => {
    await renderVisualPng(
      visual({
        kind: "vega-lite",
        source: '{"mark":"point"}',
        options: { align: "center", scale: 1.5 },
        filePath: "/docs/report.md",
      }),
      {
        resolution: 1,
        transparent: true,
        inkColor: "#fff",
        backgroundColor: "#000",
      },
    );
    expect(mocks.resolveVegaLiteOptions).toHaveBeenCalledWith({
      align: "center",
      scale: 1.5,
    });
    expect(mocks.renderVegaLiteSvgForTypst).toHaveBeenCalledWith(
      '{"mark":"point"}',
      { align: "center", scale: 1.5 },
      "/docs/report.md",
    );
    expect(mocks.rasterizeSvg).toHaveBeenCalledWith(SVG, 100, 50, 1);
  });

  it("loads the SMILES drawer and renders the standalone SVG", async () => {
    await renderVisualPng(
      visual({
        kind: "smiles",
        source: "CCO",
        options: { align: "left", scale: 1.25 },
      }),
      {
        resolution: 3,
        transparent: true,
        inkColor: "#fff",
        backgroundColor: "#000",
      },
    );
    expect(mocks.ensureSmilesLoaded).toHaveBeenCalled();
    expect(mocks.resolveSmilesOptions).toHaveBeenCalledWith({
      align: "left",
      scale: 1.25,
    });
    expect(mocks.renderSmilesSvg).toHaveBeenCalledWith("CCO", {
      align: "left",
      scale: 1.25,
    });
    expect(mocks.rasterizeSvg).toHaveBeenCalledWith(SVG, 100, 50, 3);
  });

  it("rejects SVG kinds whose raster would exceed the 4096 px axis limit", async () => {
    mocks.renderMermaidSvgForTypst.mockResolvedValue(
      '<svg width="2000" height="100" viewBox="0 0 2000 100"></svg>',
    );
    await expect(
      renderVisualPng(visual({ kind: "mermaid" }), {
        resolution: 3,
        transparent: true,
        inkColor: "#fff",
        backgroundColor: "#000",
      }),
    ).rejects.toThrow(/too large to render at 3×/);
    expect(mocks.rasterizeSvg).not.toHaveBeenCalled();
  });

  it("rejects unsupported kinds", async () => {
    await expect(
      renderVisualPng(visual({ kind: "unknown-widget" }), {
        resolution: 1,
        transparent: true,
        inkColor: "#fff",
        backgroundColor: "#000",
      }),
    ).rejects.toThrow(/Unsupported visual kind/);
  });
});

describe("background compositing", () => {
  it("composites by default and skips when transparent", async () => {
    const composite = vi.fn().mockResolvedValue(new Uint8Array([9, 9]));
    mocks.renderMermaidSvgForTypst.mockResolvedValue(SVG);
    const base = visual({ kind: "mermaid" });
    const opts = {
      resolution: 1 as const,
      transparent: false,
      inkColor: "#fff",
      backgroundColor: "rgb(1, 2, 3)",
    };
    const png = fakePng(100, 50);
    mocks.rasterizeSvg.mockResolvedValue(png);
    const result = await renderVisualPng(base, opts, { composite });
    expect(composite).toHaveBeenCalledWith(png, "rgb(1, 2, 3)");
    expect(result).toEqual(new Uint8Array([9, 9]));

    await renderVisualPng(base, { ...opts, transparent: true }, { composite });
    expect(composite).toHaveBeenCalledTimes(1);
  });
});

describe("compositePngOnBackground", () => {
  class FakeImage {
    decoding = "";
    naturalWidth = 0;
    naturalHeight = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    width = 4;
    height = 2;
    set src(_value: string) {
      this.naturalWidth = 4;
      this.naturalHeight = 2;
      queueMicrotask(() => this.onload?.());
    }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fills the background then draws the decoded PNG and re-encodes", async () => {
    const calls: string[] = [];
    const fakeCtx = {
      fillStyle: "",
      fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
        calls.push(`fillRect:${x},${y},${w},${h}:${fakeCtx.fillStyle}`);
      }),
      drawImage: vi.fn(() => {
        calls.push("drawImage");
      }),
    };
    const out = new Uint8Array([7, 8, 9]);
    class FakeOffscreenCanvas {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return fakeCtx;
      }
      convertToBlob() {
        return Promise.resolve(new Blob([out], { type: "image/png" }));
      }
    }
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);

    const result = await compositePngOnBackground(
      fakePng(100, 50),
      "rgb(10, 20, 30)",
    );
    expect(result).toEqual(out);
    expect(calls).toEqual(["fillRect:0,0,4,2:rgb(10, 20, 30)", "drawImage"]);
  });

  it("returns the input unchanged for an empty background", async () => {
    const png = fakePng(10, 10);
    expect(await compositePngOnBackground(png, "")).toBe(png);
  });
});
