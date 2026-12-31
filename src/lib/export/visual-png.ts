/**
 * Block-visual → PNG producer for the Viewer’s “Download as PNG” action.
 *
 * Loaded lazily from the Viewer after the download dialog is confirmed so
 * the math raster pipeline, the standalone diagram renderers and the SVG
 * rasterizer never enter the startup bundle. Each kind re-renders from the
 * source + resolved options captured at render time using the same
 * theme-aware standalone pipelines the typeset PDF exporter uses, then
 * rasterizes at the chosen resolution. The optional background composite is
 * shared by every kind; the `transparent` option simply skips it.
 */
import type { VisualSource } from "$lib/utils/visual-source";
import { bytesToBase64 } from "$lib/utils/base64";
import { sniffImageDimensions, sniffSvgDimensions } from "./images";
import { MAX_RASTER_AXIS_PX, rasterizeSvg } from "./svg-rasterize";
import type { MathPngOptions } from "./raster/capture";

export interface VisualPngOptions {
  resolution: 1 | 2 | 3 | 4;
  /** Skip the background composite step and keep the PNG alpha. */
  transparent: boolean;
  /** Theme ink for math, sampled from the live block. */
  inkColor: string;
  /** Viewer page background, used when transparent is false. */
  backgroundColor: string;
}

/** Injectable seam for tests; the Viewer uses the default implementation. */
export interface VisualPngDeps {
  composite?: (png: Uint8Array, backgroundColor: string) => Promise<Uint8Array>;
}

function mathStringOption(
  options: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = options[key];
  return typeof value === "string" ? value : undefined;
}

function mathNumberOption(
  options: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = options[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

/** Map a collected math block to the raster pipeline request. */
export function toDownloadMathOptions(
  visual: VisualSource,
  opts: Pick<VisualPngOptions, "resolution" | "inkColor">,
): MathPngOptions {
  const o = visual.options;
  const align = mathStringOption(o, "align");
  const fontsize = mathNumberOption(o, "fontsize") ?? 1;
  const cellScale =
    typeof visual.cellScale === "number" && visual.cellScale > 0
      ? visual.cellScale
      : 1;
  return {
    tex: visual.source,
    displayMode: true,
    resolution: opts.resolution,
    color: opts.inkColor,
    matchDomInk: true,
    // Tight standalone output: no page-like margins, shrink-wrap the display
    // so multi-row environments and tagged formulas hug their content.
    compactDisplay: true,
    intrinsicDisplay: true,
    hugTag: true,
    trimToInk: false,
    ...(align === "left" || align === "right" ? { align } : {}),
    leqno: o.leqno === true,
    fleqn: o.fleqn === true,
    // Math inherits the layout cell's font-size multiplier on screen; the
    // off-screen capture host has a fixed 16px base, so fold the cell scale
    // into the directive font multiplier. A scale of 1 leaves the default.
    ...(fontsize * cellScale !== 1
      ? { fontsize: Math.round(fontsize * cellScale * 1000) / 1000 }
      : {}),
  };
}

function pngDimensions(png: Uint8Array): { width: number; height: number } {
  return sniffImageDimensions(png, "image/png", "png", []);
}

/**
 * `renderMathToPng` clamps its internal effective scale for formulas that
 * would exceed the 4096 px axis limit, silently producing a lower-density
 * bitmap than requested. Surface that instead of claiming the chosen
 * resolution was honored.
 */
function assertMathResolutionHonored(
  png: Uint8Array,
  widthPx: number,
  heightPx: number,
  resolution: number,
): void {
  const dims = pngDimensions(png);
  if (dims.width <= 0 || dims.height <= 0) return;
  const ratios: number[] = [];
  if (widthPx > 0) ratios.push(dims.width / widthPx);
  if (heightPx > 0) ratios.push(dims.height / heightPx);
  if (ratios.length === 0) return;
  const effective = Math.min(...ratios);
  if (effective < resolution * 0.95) {
    throw new Error(
      `This formula is too large to render at ${resolution}× (${dims.width}×${dims.height}px). Choose a lower resolution.`,
    );
  }
}

async function renderMathPng(
  visual: VisualSource,
  opts: VisualPngOptions,
): Promise<Uint8Array> {
  const { renderMathToPng } = await import("./math-render");
  const rendered = await renderMathToPng(toDownloadMathOptions(visual, opts));
  assertMathResolutionHonored(
    rendered.png,
    rendered.widthPx,
    rendered.heightPx,
    opts.resolution,
  );
  return rendered.png;
}

async function renderVisualSvg(visual: VisualSource): Promise<string> {
  switch (visual.kind) {
    case "mermaid": {
      const { renderMermaidSvgForTypst } =
        await import("$lib/extensions/mermaid/export-render");
      return renderMermaidSvgForTypst(
        visual.source,
        visual.options,
        visual.renderWidthPx,
      );
    }
    case "vega-lite": {
      const [{ renderVegaLiteSvgForTypst }, { resolveVegaLiteOptions }] =
        await Promise.all([
          import("$lib/extensions/vega-lite/renderer"),
          import("$lib/extensions/vega-lite/schema"),
        ]);
      const result = await renderVegaLiteSvgForTypst(
        visual.source,
        resolveVegaLiteOptions(visual.options),
        visual.filePath ?? null,
      );
      return result.svg;
    }
    case "smiles": {
      const { ensureSmilesLoaded, renderSmilesSvg, resolveSmilesOptions } =
        await import("$lib/extensions/smiles/renderer");
      await ensureSmilesLoaded();
      return renderSmilesSvg(
        visual.source,
        resolveSmilesOptions(visual.options),
      );
    }
    default:
      throw new Error(`Unsupported visual kind: ${visual.kind}`);
  }
}

async function renderSvgPng(
  visual: VisualSource,
  opts: VisualPngOptions,
): Promise<Uint8Array> {
  const svg = await renderVisualSvg(visual);
  const warnings: string[] = [];
  const dims = sniffSvgDimensions(
    new TextEncoder().encode(svg),
    visual.kind,
    warnings,
  );
  if (!dims || dims.width <= 0 || dims.height <= 0) {
    throw new Error(
      `Could not determine the rendered ${visual.kind} dimensions.`,
    );
  }
  const targetW = Math.round(dims.width * opts.resolution);
  const targetH = Math.round(dims.height * opts.resolution);
  if (
    targetW > MAX_RASTER_AXIS_PX ||
    targetH > MAX_RASTER_AXIS_PX ||
    targetW <= 0 ||
    targetH <= 0
  ) {
    throw new Error(
      `This ${visual.kind} is too large to render at ${opts.resolution}× (${targetW}×${targetH}px; the limit is ${MAX_RASTER_AXIS_PX}px per axis). Choose a lower resolution.`,
    );
  }
  return rasterizeSvg(svg, dims.width, dims.height, opts.resolution);
}

/** Produce the PNG bytes for one collected block visual. */
export async function renderVisualPng(
  visual: VisualSource,
  opts: VisualPngOptions,
  deps: VisualPngDeps = {},
): Promise<Uint8Array> {
  let png: Uint8Array;
  if (visual.kind === "math") {
    png = await renderMathPng(visual, opts);
  } else if (
    visual.kind === "mermaid" ||
    visual.kind === "vega-lite" ||
    visual.kind === "smiles"
  ) {
    png = await renderSvgPng(visual, opts);
  } else {
    throw new Error(`Unsupported visual kind: ${visual.kind}`);
  }
  if (opts.transparent) return png;
  const composite = deps.composite ?? compositePngOnBackground;
  return composite(png, opts.backgroundColor);
}

/* ─────────────────────── background compositing ──────────────────────── */

interface CompositeCanvas {
  width: number;
  height: number;
  getContext(id: "2d"): {
    fillStyle: string | CanvasGradient | CanvasPattern;
    fillRect(x: number, y: number, w: number, h: number): void;
    drawImage(
      image: CanvasImageSource,
      dx: number,
      dy: number,
      dw?: number,
      dh?: number,
    ): void;
  } | null;
  convertToBlob?: (options?: { type?: string }) => Promise<Blob>;
  toBlob?: (
    cb: (b: Blob | null) => void,
    type?: string,
    quality?: unknown,
  ) => void;
  toDataURL?: (type?: string, quality?: unknown) => string;
}

function createCompositeCanvas(width: number, height: number): CompositeCanvas {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height) as unknown as CompositeCanvas;
  }
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas as unknown as CompositeCanvas;
  }
  throw new Error("No canvas implementation available for PNG compositing");
}

function loadPngForComposite(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      reject(new Error("No Image constructor available for PNG compositing"));
      return;
    }
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error("Could not decode the rendered PNG to apply background"),
      );
    img.src = dataUrl;
  });
}

async function encodeCanvasPng(canvas: CompositeCanvas): Promise<Uint8Array> {
  if (typeof canvas.convertToBlob === "function") {
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (typeof canvas.toBlob === "function") {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob!((b) => resolve(b), "image/png"),
    );
    if (!blob) throw new Error("PNG compositing failed to encode the image");
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (typeof canvas.toDataURL === "function") {
    const dataUrl = canvas.toDataURL("image/png");
    const comma = dataUrl.indexOf(",");
    const binary = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  throw new Error("Canvas has no PNG export method");
}

/**
 * Paint `backgroundColor` behind a transparent PNG (math and diagram
 * rasters) and re-encode it. The existing raster caches stay behind this
 * step, so the default theme-matched download is opaque while the
 * transparent option simply never calls this function.
 */
export async function compositePngOnBackground(
  png: Uint8Array,
  backgroundColor: string,
): Promise<Uint8Array> {
  if (!backgroundColor || backgroundColor.trim() === "") return png;
  const dataUrl = `data:image/png;base64,${bytesToBase64(png)}`;
  const image = await loadPngForComposite(dataUrl);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) {
    throw new Error("Could not read the rendered PNG dimensions");
  }
  const canvas = createCompositeCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not acquire a 2D canvas context");
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0);
  return encodeCanvasPng(canvas);
}
