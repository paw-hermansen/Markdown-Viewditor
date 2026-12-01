/**
 * KaTeX math → PNG images for the Typst export.
 *
 * The typeset PDF embeds math as KaTeX-rendered bitmaps (plan §5.4): the
 * viewer's own KaTeX output, pixel-identical, instead of a KaTeX→Typst
 * converter. Contracts:
 *
 * - **Ink color**: `renderMathToPng` forces `#000` ink unless `color` is
 *   passed (the ODT/DOCX neutral-document contract). This exporter is
 *   theme-capable — math must carry the theme's text ink or it is
 *   black-on-dark. Every cache key includes the color.
 * - **Explicit scale**: `resolution` is always passed (the
 *   html2canvas-pro contract — never let it default to devicePixelRatio).
 * - **Natural sizing**: `trimToInk: false` keeps the captured line box, so
 *   `inlineMathShiftPx(H) = H/2 − LINE_CENTER_ABOVE_BASELINE_PX` (the DOCX
 *   calibration, shared via `../dimensions.ts`) lands the frame center at
 *   the line-box center: the same placement the ODT `Formula` style makes.
 *   (The `inlineBaselineProbe` measurement in math-render.ts would be an
 *   exact per-formula refinement — reserved for the W0 spike comparison.)
 * - **Display layout** at the page content width (718px) so `\tag{}`
 *   lands at the 10mm right margin; formulas wider than the page clamp
 *   through the shared `fitFrameToPage`.
 * - Repeated formulas cost one capture: a small LRU keyed by the formula
 *   and every option that affects the bitmap.
 */
import { mergeOptions } from "$lib/extensions/directive-merge";
import { lookupDirectiveState } from "$lib/extensions/directives";
import { KATEX_OPTIONS_SCHEMA } from "$lib/extensions/katex";
import { fitFrameToPage, inlineMathShiftPx } from "../dimensions";
import { renderMathToPng } from "../math-render";
import type { TypstBuildContext } from "./context";
import { stringLiteral } from "./esc";
import { TYPST_PAGE_CONTENT_WIDTH_PX, pxToPt } from "./geometry";

/** Supersample multiplier for math bitmaps (sharpness only). */
export const MATH_RASTER_RESOLUTION = 2;

/**
 * Resolve the math render options for one formula — the same merge the
 * ODT exporter's `buildMathRenderOpts` does: HTML-comment directive state
 * at the formula's source line, overridden by explicit fence attributes
 * (` ```math {fontsize=2.0 leqno} `).
 */
export function resolveMathOptions(
  ctx: TypstBuildContext,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
): MathRenderOptions {
  const dirState = lookupDirectiveState(ctx.mathDirectiveStateMap, sourceLine);
  const merged = mergeOptions(KATEX_OPTIONS_SCHEMA, dirState, fenceOpts);
  const opts: MathRenderOptions = {};
  if (merged.leqno !== undefined) opts.leqno = !!merged.leqno;
  if (merged.fleqn !== undefined) opts.fleqn = !!merged.fleqn;
  if (typeof merged.fontsize === "number" && merged.fontsize !== 1.0) {
    opts.fontsize = merged.fontsize;
  }
  return opts;
}

/** Directive/fence math options (KaTeX render options — plan §5.4). */
export interface MathRenderOptions {
  fontsize?: number;
  leqno?: boolean;
  fleqn?: boolean;
}

/**
 * The KaTeX base size for a body text size (px). Viewer parity: KaTeX
 * renders at 1.21em of its host, and the viewer's math sits at
 * `1.21 × body` — so the raster target is the body size itself and the
 * displayed base lands identical to the screen. (The ODT/DOCX exporters
 * use their own neutral-document calibration — `bodyPt × 4/3 ÷ 1.21` in
 * docx/dimensions docs — unchanged there.)
 */
export function mathTargetFontSizePx(bodyTextSizePx: number): number {
  return bodyTextSizePx;
}

interface MathRaster {
  png: Uint8Array;
  widthPx: number;
  heightPx: number;
}

const CACHE_LIMIT = 256;
const rasterCache = new Map<string, MathRaster>();

/** Drop all cached math rasters (tests; the cache persists across exports). */
export function clearMathCache(): void {
  rasterCache.clear();
}

function rasterKey(
  tex: string,
  displayMode: boolean,
  opts: MathRenderOptions,
  ctx: TypstBuildContext,
): string {
  return JSON.stringify([
    tex,
    displayMode,
    MATH_RASTER_RESOLUTION,
    ctx.mathTargetFontSizePx,
    ctx.mathColor,
    opts.fontsize ?? null,
    opts.leqno ?? null,
    opts.fleqn ?? null,
  ]);
}

async function rasterizeMath(
  tex: string,
  displayMode: boolean,
  opts: MathRenderOptions,
  ctx: TypstBuildContext,
): Promise<MathRaster> {
  const key = rasterKey(tex, displayMode, opts, ctx);
  const hit = rasterCache.get(key);
  if (hit) {
    // Refresh LRU position.
    rasterCache.delete(key);
    rasterCache.set(key, hit);
    return hit;
  }
  const raster = await renderMathToPng({
    tex,
    displayMode,
    resolution: MATH_RASTER_RESOLUTION,
    targetFontSize: ctx.mathTargetFontSizePx,
    trimToInk: false,
    matchDomInk: true,
    color: ctx.mathColor,
    fontsize: opts.fontsize,
    leqno: opts.leqno,
    fleqn: opts.fleqn,
    ...(displayMode ? { layoutWidthPx: TYPST_PAGE_CONTENT_WIDTH_PX } : {}),
  });
  if (rasterCache.size >= CACHE_LIMIT) {
    rasterCache.delete(rasterCache.keys().next().value!);
  }
  rasterCache.set(key, raster);
  return raster;
}

async function embedMath(
  tex: string,
  displayMode: boolean,
  opts: MathRenderOptions,
  ctx: TypstBuildContext,
): Promise<MathRaster & { name: string }> {
  const key = rasterKey(tex, displayMode, opts, ctx);
  const raster = await rasterizeMath(tex, displayMode, opts, ctx);
  const existing = ctx.mathNames.get(key);
  if (existing) return { ...raster, name: existing };
  const name = `math${ctx.imageCounter.n++}.png`;
  ctx.assets.set(name, raster.png);
  ctx.mathNames.set(key, name);
  return { ...raster, name };
}

function imageCall(
  name: string,
  tex: string,
  widthPx: number,
  heightPx?: number,
): string {
  const size =
    heightPx !== undefined
      ? `width: ${pxToPt(widthPx).toFixed(2)}pt, height: ${pxToPt(heightPx).toFixed(2)}pt`
      : `width: ${pxToPt(widthPx).toFixed(2)}pt`;
  return `image(${stringLiteral(name)}, ${size}, alt: ${stringLiteral(tex)})`;
}

/** Inline `$…$` — a baseline-shifted box sized to the formula's line box. */
export async function renderMathInline(
  tex: string,
  ctx: TypstBuildContext,
  opts: MathRenderOptions = {},
): Promise<string> {
  const source = tex.trimEnd();
  const { name, widthPx, heightPx } = await embedMath(source, false, opts, ctx);
  const baseline = pxToPt(inlineMathShiftPx(heightPx));
  return `#box(baseline: ${baseline.toFixed(2)}pt, ${imageCall(name, source, widthPx, heightPx)})`;
}

/** Display `$$…$$` — a centered block, clamped to the page content width. */
export async function renderMathBlock(
  tex: string,
  ctx: TypstBuildContext,
  opts: MathRenderOptions = {},
): Promise<string> {
  const source = tex.trimEnd();
  const { name, widthPx, heightPx } = await embedMath(source, true, opts, ctx);
  const frame = fitFrameToPage(TYPST_PAGE_CONTENT_WIDTH_PX, widthPx, heightPx);
  return `#align(center, ${imageCall(name, source, frame.frameWidthPx)})`;
}
