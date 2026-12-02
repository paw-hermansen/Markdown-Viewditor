/**
 * Spike #2 — batch-slicing pixel equality (plan: raster-path-optimization).
 *
 * Question: does moving a formula's capture to a different integer offset
 * within a shared html2canvas capture change its rasterized pixels? If not,
 * Phase 2 (one html2canvas call per batch of formulas, sliced per formula)
 * can hold the bit-identical output bar. If yes, batching may only be
 * achievable at the ink-identical bar (fixture churn).
 *
 * Three-way comparison per corpus formula (see plan):
 *   A — production pipeline: `renderMathToPng` exactly as shipped.
 *   C — spike capture geometry (mirrored from math-render.ts), one formula
 *       per html2canvas call, capture root at top 0.
 *   B — same spike geometry, ALL formulas stacked at integer offsets in one
 *       capture root tree, ONE html2canvas call, sliced per formula.
 *
 * Reads:
 *   A ↔ C  spike fidelity: the mirror below reproduces the production
 *          pipeline pixel-for-pixel. A diff here means the mirror drifted
 *          from math-render.ts — fix it before trusting C ↔ B.
 *   C ↔ B  THE go/no-go: batching + slicing must be translation-identical.
 *   A ↔ B  end-to-end (what Phase 2 would ship).
 *
 * Plus a fractional-offset probe: the same capture root captured at top 0
 * and top 0.5 px. Sensitivity here means antialiasing depends on sub-pixel
 * position, so batch offsets must stay integral (they are, by construction:
 * capture heights are ceil-ed integers).
 *
 * Everything here is throwaway diagnostic code — the production batch API
 * (Phase 2) will re-derive its geometry inside math-render.ts.
 */
import katex from "katex";
import "katex/contrib/mhchem";
import {
  cropTransparentBounds,
  ensureMathFontsLoaded,
  measureMathVisualBounds,
  renderMathToPng,
  stabilizeSvgForRaster,
} from "$lib/export/math-render";
import type { CorpusFormula } from "./corpus";

// ── mirrors of math-render.ts internals (validated by the A↔C read) ──
const BUFFER_PX = 20;
const HORIZONTAL_BUFFER_PX = 20;
const MATH_HOST_WIDTH_PX = 600;

export interface PixelDiff {
  dimsEqual: boolean;
  aWidth: number;
  aHeight: number;
  bWidth: number;
  bHeight: number;
  totalPixels: number;
  differingPixels: number;
  /** Largest per-channel (RGBA) absolute difference. 0 = identical. */
  maxChannelDelta: number;
}

export interface FormulaSpikeResult {
  name: string;
  displayMode: boolean;
  /** Production cropped bitmap size. */
  aSize: [number, number];
  cSize: [number, number];
  bSize: [number, number];
  ac: PixelDiff;
  cb: PixelDiff;
  ab: PixelDiff;
}

export interface SpikeResult {
  scale: number;
  formulas: FormulaSpikeResult[];
  /** Same capture root at top 0 vs top 0.5 px (sub-pixel AA sensitivity). */
  fractionalProbe: PixelDiff;
  verdict: {
    /** C↔B identical for every formula: batching is translation-identical. */
    batchTranslationIdentical: boolean;
    /** A↔C identical for every formula: the mirror reproduces production. */
    spikeFidelityIdentical: boolean;
    cbDifferingPixels: number;
    cbMaxChannelDelta: number;
  };
}

interface CaptureGeometry {
  captureCssW: number;
  captureCssH: number;
  effectiveScale: number;
  bitmapW: number;
  bitmapH: number;
  targetOffsetX: number;
  targetOffsetY: number;
  targetCssW: number;
}

const html2canvasPro = async () =>
  (await import("html2canvas-pro")).default;

function createHost(id: string): HTMLElement {
  const host = document.createElement("div");
  host.id = id;
  host.setAttribute("aria-hidden", "true");
  host.style.position = "fixed";
  host.style.left = "-99999px";
  host.style.top = "0";
  host.style.pointerEvents = "none";
  host.style.zIndex = "-1";
  host.style.fontSize = "16px";
  host.style.lineHeight = "normal";
  host.style.setProperty("counter-reset", "katexEqnNo mmlEqnNo");
  host.style.color = "#000";
  host.style.width = `${MATH_HOST_WIDTH_PX}px`;
  document.body.appendChild(host);
  return host;
}

function installHostStyles(host: HTMLElement): void {
  const fontStyle = document.createElement("style");
  fontStyle.textContent = `.katex { font-size: calc(1.21em * var(--katex-font-scale, 1)); }
.katex-display.fleqn.leqno > .katex > .katex-html > .tag { left: -2em; }`;
  host.appendChild(fontStyle);
}

function settle(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

/** Mirror of renderMathToPng's wrapper construction. */
function mountWrapper(host: HTMLElement, f: CorpusFormula): HTMLElement {
  const katexHtml = katex.renderToString(f.tex, {
    output: "html",
    throwOnError: false,
    displayMode: f.displayMode,
    leqno: undefined,
    fleqn: undefined,
  });
  const wrapperStyle = f.displayMode
    ? `display:block;padding:${BUFFER_PX}px 0;`
    : "display:inline-block;";
  const inlineBaselineProbe = f.displayMode
    ? ""
    : '<span aria-hidden="true" style="display:inline-block;width:0;height:0;line-height:0;overflow:hidden;vertical-align:baseline;visibility:hidden;"></span>';
  const wrapper = document.createElement("div");
  wrapper.setAttribute("style", wrapperStyle);
  wrapper.innerHTML = inlineBaselineProbe + katexHtml;
  host.appendChild(wrapper);
  return wrapper;
}

/** Mirror of renderMathToPng's capture geometry (post-measurement part). */
function computeGeometry(
  target: HTMLElement,
  displayMode: boolean,
  requestedScale: number,
): CaptureGeometry {
  const bounds = measureMathVisualBounds(target);
  const targetRect = target.getBoundingClientRect();
  const layoutCssW = Math.max(1, Math.ceil(targetRect.width));
  const layoutCssH = Math.max(1, Math.ceil(targetRect.height));
  const visualLeft = bounds.left;
  const visualRight = bounds.right;
  const visualTop = bounds.top;
  const visualBottom = bounds.bottom;
  const displayOverflowsHorizontally =
    displayMode && (visualLeft < 0 || visualRight > layoutCssW);
  const hBuffer =
    !displayMode || displayOverflowsHorizontally ? HORIZONTAL_BUFFER_PX : 0;
  const captureCssW = Math.max(
    layoutCssW,
    Math.ceil(visualRight - visualLeft + 2 * hBuffer),
  );
  const captureCssH = Math.max(
    layoutCssH,
    Math.ceil(visualBottom - visualTop + 2 * BUFFER_PX),
  );
  const maxScaleByAxis = Math.min(
    4096 / captureCssW,
    4096 / captureCssH,
  );
  const effectiveScale = Math.min(requestedScale, maxScaleByAxis);
  return {
    captureCssW,
    captureCssH,
    effectiveScale,
    bitmapW: Math.max(1, Math.round(captureCssW * effectiveScale)),
    bitmapH: Math.max(1, Math.round(captureCssH * effectiveScale)),
    targetOffsetX: Math.max(0, -visualLeft + hBuffer),
    targetOffsetY: Math.max(0, -visualTop + BUFFER_PX),
    targetCssW: targetRect.width,
  };
}

/** Mirror of renderMathToPng's capture-root construction. */
function buildCaptureRoot(
  target: HTMLElement,
  geom: CaptureGeometry,
  topCss: number,
): HTMLElement {
  const captureRoot = document.createElement("div");
  captureRoot.style.position = "absolute";
  captureRoot.style.left = "0";
  captureRoot.style.top = `${topCss}px`;
  captureRoot.style.overflow = "visible";
  captureRoot.style.width = `${geom.captureCssW}px`;
  captureRoot.style.height = `${geom.captureCssH}px`;
  target.style.position = "relative";
  target.style.boxSizing = "border-box";
  target.style.width = `${Math.max(0, geom.targetCssW)}px`;
  target.style.left = `${geom.targetOffsetX}px`;
  target.style.top = `${geom.targetOffsetY}px`;
  captureRoot.appendChild(target);
  return captureRoot;
}

/** Mirror of renderMathToPng's crop sequence for the spike's option set
 * (no trimToInk, no matchDomInk). */
function cropLikeProduction(
  canvas: HTMLCanvasElement,
  displayMode: boolean,
  scale: number,
): HTMLCanvasElement {
  const croppedV = cropTransparentBounds(canvas, BUFFER_PX, scale, "vertical");
  return displayMode
    ? croppedV
    : cropTransparentBounds(
        croppedV,
        HORIZONTAL_BUFFER_PX,
        scale,
        "horizontal",
      );
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob: Blob | null = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png"),
  );
  if (!blob) throw new Error("spike: toBlob returned null");
  return new Uint8Array(await blob.arrayBuffer());
}

export async function pngToRgba(png: Uint8Array): Promise<ImageData> {
  const bitmap = await createImageBitmap(
    new Blob([png.slice().buffer as ArrayBuffer], { type: "image/png" }),
  );
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("spike: no 2d context");
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export function diffRgba(a: ImageData, b: ImageData): PixelDiff {
  const dimsEqual = a.width === b.width && a.height === b.height;
  const out: PixelDiff = {
    dimsEqual,
    aWidth: a.width,
    aHeight: a.height,
    bWidth: b.width,
    bHeight: b.height,
    totalPixels: dimsEqual ? a.width * a.height : 0,
    differingPixels: 0,
    maxChannelDelta: 0,
  };
  if (!dimsEqual) return out;
  const da = a.data;
  const db = b.data;
  for (let i = 0; i < da.length; i += 4) {
    let differs = false;
    for (let c = 0; c < 4; c++) {
      const delta = Math.abs(da[i + c] - db[i + c]);
      if (delta !== 0) {
        differs = true;
        if (delta > out.maxChannelDelta) out.maxChannelDelta = delta;
      }
    }
    if (differs) out.differingPixels++;
  }
  return out;
}

interface PreparedFormula {
  f: CorpusFormula;
  wrapper: HTMLElement;
  geom: CaptureGeometry;
}

async function prepareInHost(
  host: HTMLElement,
  f: CorpusFormula,
): Promise<PreparedFormula> {
  const wrapper = mountWrapper(host, f);
  await settle();
  const geom = computeGeometry(wrapper, f.displayMode, 2);
  return { f, wrapper, geom };
}

/** C: one formula per html2canvas call via the mirrored geometry. */
async function captureSolo(
  host: HTMLElement,
  prepared: PreparedFormula,
  html2canvas: (typeof import("html2canvas-pro"))["default"],
  hostTopCss = 0,
): Promise<{ rgba: ImageData; png: Uint8Array }> {
  const { wrapper, geom, f } = prepared;
  const captureRoot = buildCaptureRoot(wrapper, geom, hostTopCss);
  host.appendChild(captureRoot);
  try {
    const canvas: HTMLCanvasElement = await html2canvas(captureRoot, {
      backgroundColor: null,
      scale: geom.effectiveScale,
      logging: false,
      width: geom.captureCssW,
      height: geom.captureCssH,
      windowWidth: geom.captureCssW + 200,
      windowHeight: geom.captureCssH + 200,
      onclone: (doc: Document) => stabilizeSvgForRaster(doc),
    });
    const cropped = cropLikeProduction(canvas, f.displayMode, geom.effectiveScale);
    const png = await canvasToPngBytes(cropped);
    return { rgba: await pngToRgba(png), png };
  } finally {
    captureRoot.remove();
  }
}

export async function runSpike(corpus: CorpusFormula[]): Promise<SpikeResult> {
  const html2canvas = await html2canvasPro();
  await ensureMathFontsLoaded();

  const host = createHost("spike-host");
  installHostStyles(host);
  try {
    // ── A: production pipeline ──
    const aResults = new Map<string, ImageData>();
    for (const f of corpus) {
      const rendered = await renderMathToPng({
        tex: f.tex,
        displayMode: f.displayMode,
        resolution: 2,
      });
      aResults.set(f.name, await pngToRgba(rendered.png));
    }

    // ── C: mirrored geometry, solo captures ──
    const prepared: PreparedFormula[] = [];
    const cResults = new Map<string, ImageData>();
    for (const f of corpus) {
      const p = await prepareInHost(host, f);
      prepared.push(p);
      const c = await captureSolo(host, p, html2canvas);
      cResults.set(f.name, c.rgba);
    }

    // ── B: one html2canvas call for all formulas at integer offsets ──
    const maxW = Math.max(...prepared.map((p) => p.geom.captureCssW));
    const totalH = prepared.reduce((s, p) => s + p.geom.captureCssH, 0);
    const batchRoot = document.createElement("div");
    batchRoot.style.position = "absolute";
    batchRoot.style.left = "0";
    batchRoot.style.top = "0";
    batchRoot.style.width = `${maxW}px`;
    batchRoot.style.height = `${totalH}px`;
    host.appendChild(batchRoot);
    const offsets: number[] = [];
    let cumY = 0;
    for (const p of prepared) {
      offsets.push(cumY);
      const cr = buildCaptureRoot(p.wrapper, p.geom, cumY);
      batchRoot.appendChild(cr);
      cumY += p.geom.captureCssH;
    }
    await settle();
    const batchCanvas: HTMLCanvasElement = await html2canvas(batchRoot, {
      backgroundColor: null,
      scale: 2,
      logging: false,
      width: maxW,
      height: totalH,
      windowWidth: maxW + 200,
      windowHeight: totalH + 200,
      onclone: (doc: Document) => stabilizeSvgForRaster(doc),
    });
    const bResults = new Map<string, ImageData>();
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      const y = Math.round(offsets[i] * p.geom.effectiveScale);
      const slice = document.createElement("canvas");
      slice.width = p.geom.bitmapW;
      slice.height = p.geom.bitmapH;
      const ctx = slice.getContext("2d");
      if (!ctx) throw new Error("spike: no 2d context");
      ctx.drawImage(
        batchCanvas,
        0,
        y,
        p.geom.bitmapW,
        p.geom.bitmapH,
        0,
        0,
        p.geom.bitmapW,
        p.geom.bitmapH,
      );
      const cropped = cropLikeProduction(
        slice,
        p.f.displayMode,
        p.geom.effectiveScale,
      );
      bResults.set(p.f.name, await pngToRgba(await canvasToPngBytes(cropped)));
    }
    batchRoot.remove();

    // ── per-formula diffs ──
    const formulas: FormulaSpikeResult[] = prepared.map((p) => {
      const a = aResults.get(p.f.name)!;
      const c = cResults.get(p.f.name)!;
      const b = bResults.get(p.f.name)!;
      return {
        name: p.f.name,
        displayMode: p.f.displayMode,
        aSize: [a.width, a.height],
        cSize: [c.width, c.height],
        bSize: [b.width, b.height],
        ac: diffRgba(a, c),
        cb: diffRgba(c, b),
        ab: diffRgba(a, b),
      };
    });

    // ── fractional-offset probe (same capture root at 0 and 0.5 px) ──
    const probeFormula =
      prepared.find((p) => p.f.name === "display-nested-sqrt") ?? prepared[0];
    const probeHost = createHost("spike-probe-host");
    installHostStyles(probeHost);
    const probeWrapper = mountWrapper(probeHost, probeFormula.f);
    await settle();
    const probeGeom = computeGeometry(
      probeWrapper,
      probeFormula.f.displayMode,
      2,
    );
    const probeAt = async (topCss: number): Promise<ImageData> => {
      const cr = buildCaptureRoot(probeWrapper, probeGeom, topCss);
      probeHost.appendChild(cr);
      try {
        const canvas: HTMLCanvasElement = await html2canvas(cr, {
          backgroundColor: null,
          scale: probeGeom.effectiveScale,
          logging: false,
          width: probeGeom.captureCssW,
          height: probeGeom.captureCssH,
          windowWidth: probeGeom.captureCssW + 200,
          windowHeight: probeGeom.captureCssH + 200,
          onclone: (doc: Document) => stabilizeSvgForRaster(doc),
        });
        return await pngToRgba(await canvasToPngBytes(canvas));
      } finally {
        cr.remove();
      }
    };
    const probe0 = await probeAt(0);
    const probe05 = await probeAt(0.5);
    probeHost.remove();
    const fractionalProbe = diffRgba(probe0, probe05);

    const cbDifferingPixels = formulas.reduce(
      (s, r) => s + r.cb.differingPixels,
      0,
    );
    const cbMaxChannelDelta = formulas.reduce(
      (s, r) => Math.max(s, r.cb.maxChannelDelta),
      0,
    );
    return {
      scale: 2,
      formulas,
      fractionalProbe,
      verdict: {
        batchTranslationIdentical: formulas.every(
          (r) => r.cb.differingPixels === 0 && r.cb.dimsEqual,
        ),
        spikeFidelityIdentical: formulas.every(
          (r) => r.ac.differingPixels === 0 && r.ac.dimsEqual,
        ),
        cbDifferingPixels,
        cbMaxChannelDelta,
      },
    };
  } finally {
    host.remove();
  }
}
