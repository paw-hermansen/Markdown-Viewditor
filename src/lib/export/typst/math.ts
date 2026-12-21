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
import {
  resolveMathAlign,
  type MathAlign,
} from "$lib/extensions/katex/renderer";
import type Token from "markdown-it/lib/token.mjs";
import { isExplicit } from "../../extensions/cell-fallback";
import { fitFrameToPage, inlineMathShiftPx } from "../dimensions";
import {
  clearMathRasterCache,
  renderMathToPng,
  type MathPngOptions,
} from "../math-render";
import type { MathEmbedded } from "./context";
import type { TypstBuildContext } from "./context";
import { fenceAttrs } from "./diagrams";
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
  opts.align = resolveMathAlign(merged);
  // Cell align fallback (§6.3): the enclosing layout cell's align fills in
  // below fence attrs and directive state (fleqn counts as explicit — it
  // is the alias of align=left).
  const alignExplicit =
    isExplicit(fenceOpts, "align") ||
    isExplicit(fenceOpts, "fleqn") ||
    isExplicit(dirState, "align") ||
    isExplicit(dirState, "fleqn");
  if (!alignExplicit && ctx.cellAlign) {
    opts.align = ctx.cellAlign;
  }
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
  align?: MathAlign;
  leqno?: boolean;
  fleqn?: boolean;
}

/**
 * Math options for one formula token: fence `{…}` attrs + directive state
 * at the formula's source line. The merge `blocks.ts`'s `mathOpts`
 * performs — shared with the warm collector so a pre-rendered cache entry
 * and a walk render can never resolve options differently.
 */
export function resolveTokenMathOptions(
  ctx: TypstBuildContext,
  sourceLine: number,
  language = "",
): MathRenderOptions {
  return resolveMathOptions(
    ctx,
    sourceLine,
    language ? fenceAttrs(language, KATEX_OPTIONS_SCHEMA) : {},
  );
}

/**
 * Map one formula to its raster request — the single source of truth used
 * by `rasterizeMath` and `collectMathRasterItems` (the warm cache key is
 * derived from exactly these fields in math-render.ts).
 */
export function toMathPngOptions(
  tex: string,
  displayMode: boolean,
  opts: MathRenderOptions,
  ctx: TypstBuildContext,
): MathPngOptions {
  return {
    tex: tex.trimEnd(),
    displayMode,
    resolution: MATH_RASTER_RESOLUTION,
    // §7.5: a scaled layout cell folds its scale into the capture *target*
    // (never a post-hoc bitmap upscale); `targetFontSize` is part of the
    // raster cache key, so scaled and unscaled formulas never collide.
    targetFontSize: ctx.mathTargetFontSizePx * (ctx.cellScale ?? 1),
    trimToInk: false,
    matchDomInk: true,
    color: ctx.mathColor,
    fontsize: opts.fontsize,
    align: opts.align,
    leqno: opts.leqno,
    fleqn: opts.fleqn,
    // Line-breaking width is the *unscaled* cell width: scaled text wraps
    // earlier, exactly like the viewer (font-size scales, the box doesn't).
    ...(displayMode
      ? {
          layoutWidthPx: ctx.cellContentWidthPx ?? TYPST_PAGE_CONTENT_WIDTH_PX,
        }
      : {}),
  };
}

/**
 * Collect every math formula in the token tree as raster requests, for
 * `warmMathRasterCache` to batch-render before the sequential export walk
 * starts (Phase 2 of the raster path plan).
 *
 * Best-effort prediction: source lines are approximated from enclosing
 * token maps, so an item whose directive options differ from the walk's
 * simply misses the cache and renders per-formula later. The rendering
 * itself never depends on this collector. Covers `math_block`, `` ```math ``
 * fences and `math_inline` (including inside footnotes and details bodies,
 * which live in the same flat token stream).
 */
export function collectMathRasterItems(
  tokens: Token[],
  ctx: TypstBuildContext,
): MathPngOptions[] {
  const items: MathPngOptions[] = [];
  const walk = (list: Token[], sourceLine: number): void => {
    for (const token of list) {
      const line = token.map?.[0] ?? sourceLine;
      if (token.type === "math_block") {
        items.push(
          toMathPngOptions(
            token.content,
            true,
            resolveTokenMathOptions(ctx, line),
            ctx,
          ),
        );
      } else if (
        token.type === "fence" &&
        token.info.trim().split(/\s+/)[0].toLowerCase() === "math"
      ) {
        items.push(
          toMathPngOptions(
            token.content,
            true,
            resolveTokenMathOptions(ctx, line, token.info.trim()),
            ctx,
          ),
        );
      } else if (token.type === "math_inline") {
        items.push(
          toMathPngOptions(
            token.content,
            false,
            resolveTokenMathOptions(ctx, line),
            ctx,
          ),
        );
      }
      if (token.children?.length) {
        walk(token.children, line);
      }
    }
  };
  walk(tokens, 0);
  return items;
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

/**
 * Drop all cached math rasters (tests). Rasters are cached inside
 * math-render — keyed with the environment fingerprint (zoom/DPR/theme), so
 * they cannot go stale across exports — and are returned as byte copies.
 * This module keeps no raster cache of its own: a second LRU here once keyed
 * rasters without that fingerprint and could serve pre-drift bitmaps after an
 * app-zoom change.
 */
export function clearMathCache(): void {
  clearMathRasterCache();
}

/**
 * Per-document asset dedup key (ctx.mathNames): two identical formulas in
 * one document embed one raster. Not a cache key — see clearMathCache.
 */
function rasterKey(
  tex: string,
  displayMode: boolean,
  opts: MathRenderOptions,
  ctx: TypstBuildContext,
): string {
  // Keyed on the effective raster request (`toMathPngOptions` fields — the
  // same ones math-render's cache uses): a scaled layout cell changes
  // `targetFontSize`/`layoutWidthPx`, and must never share a bitmap with
  // an unscaled one.
  const png = toMathPngOptions(tex, displayMode, opts, ctx);
  return JSON.stringify([
    png.tex,
    png.displayMode,
    png.resolution,
    png.targetFontSize,
    png.layoutWidthPx ?? null,
    png.color,
    png.fontsize ?? null,
    png.align ?? null,
    png.leqno ?? null,
    png.fleqn ?? null,
  ]);
}

async function rasterizeMath(
  tex: string,
  displayMode: boolean,
  opts: MathRenderOptions,
  ctx: TypstBuildContext,
): Promise<MathRaster> {
  return renderMathToPng(toMathPngOptions(tex, displayMode, opts, ctx));
}

async function embedMath(
  tex: string,
  displayMode: boolean,
  opts: MathRenderOptions,
  ctx: TypstBuildContext,
): Promise<MathEmbedded> {
  // One capture and one asset per unique formula per document — the dedup
  // runs before the raster call so repeats never re-capture.
  const key = rasterKey(tex, displayMode, opts, ctx);
  const existing = ctx.mathNames.get(key);
  if (existing) return existing;
  const raster = await rasterizeMath(tex, displayMode, opts, ctx);
  const embedded: MathEmbedded = {
    name: `math${ctx.imageCounter.n++}.png`,
    widthPx: raster.widthPx,
    heightPx: raster.heightPx,
  };
  ctx.assets.set(embedded.name, raster.png);
  ctx.mathNames.set(key, embedded);
  return embedded;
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

/** Display `$$…$$` — an aligned block, clamped to the content column. */
export async function renderMathBlock(
  tex: string,
  ctx: TypstBuildContext,
  opts: MathRenderOptions = {},
): Promise<string> {
  const source = tex.trimEnd();
  const { name, widthPx, heightPx } = await embedMath(source, true, opts, ctx);
  // Inside a layout cell the clamp target is the cell's content width
  // (plan §7.2), not the page column.
  const frame = fitFrameToPage(
    ctx.cellContentWidthPx ?? TYPST_PAGE_CONTENT_WIDTH_PX,
    widthPx,
    heightPx,
  );
  const align = opts.align ?? "center";
  return `#align(${align}, ${imageCall(name, source, frame.frameWidthPx)})`;
}
