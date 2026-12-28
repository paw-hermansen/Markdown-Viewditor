import {
  measureMathIntrinsicWidth,
  renderMathToMathml,
  renderMathToPng,
  type MathmlRenderOptions,
} from "../math-render";
import {
  buildMathRenderOpts as sharedMathOpts,
  buildMermaidOptions as sharedMermaidOpts,
  buildSmilesOptions as sharedSmilesOpts,
  buildVegaLiteOptions as sharedVegaOpts,
  type FenceOptionSource,
  type MermaidExportOptions,
} from "../resolve-options";
import { rasterizeSvg } from "../svg-rasterize";
import type { VegaLiteRenderOptions } from "$lib/extensions/vega-lite/schema";
import type { SmilesRenderOptions } from "$lib/extensions/smiles/renderer";
import { escapeXml } from "$lib/utils/escape";
import { S } from "./odf-styles";
import { fitFrameToPage, ODT_PAGE_CONTENT_WIDTH_PX } from "./dimensions";
import type { OdtBuildContext } from "./context";
import { OPTION_ODT_DIAGRAM_THEMES } from "../odt/options";

export function uniqueDrawName(ctx: OdtBuildContext, base: string): string {
  const count = ctx.drawNameCount.get(base) ?? 0;
  ctx.drawNameCount.set(base, count + 1);
  return count === 0 ? base : `${base}_${count + 1}`;
}

/**
 * The namespace's directive map plus the cell's fallbacks (§6.3) as one
 * `CellFallback` — the same transport the viewer reads off fence tokens.
 * (`OdtBuildContext` still carries the scalars; its blocks walker sets
 * them — `odt/context.ts`/`odt/blocks.ts` are outside this phase's file
 * set, so they are wrapped here rather than collapsed at the source.)
 */
function sourceOf(
  ctx: OdtBuildContext,
  directiveStateMap: FenceOptionSource["directiveStateMap"],
): FenceOptionSource {
  return {
    directiveStateMap,
    cell: ctx.cell,
  };
}

export function buildMathRenderOpts(
  ctx: OdtBuildContext,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
): MathmlRenderOptions {
  return sharedMathOpts(
    sourceOf(ctx, ctx.directiveStateMap),
    sourceLine,
    fenceOpts,
  );
}

export function buildMermaidOptions(
  ctx: OdtBuildContext,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
): MermaidExportOptions {
  return sharedMermaidOpts(
    sourceOf(ctx, ctx.mermaidDirectiveStateMap),
    sourceLine,
    fenceOpts,
    // The export dialog's "keep the document's diagram themes" choice
    // (option-settings.ts remembers it).
    ctx.options[OPTION_ODT_DIAGRAM_THEMES] !== false,
  );
}

export function buildSmilesOptions(
  ctx: OdtBuildContext,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
): SmilesRenderOptions {
  // A neutral document (white page, black text — the same contract as the
  // hardcoded light hljs palette in highlight.ts and the forced #000 ink in
  // math-render.ts) pins `theme=auto` to light; an explicitly pinned theme
  // is the writer's deliberate choice and is honored.
  return sharedSmilesOpts(
    sourceOf(ctx, ctx.smilesDirectiveStateMap),
    sourceLine,
    fenceOpts,
    { autoTheme: "light" },
  );
}

export function buildVegaLiteOptions(
  ctx: OdtBuildContext,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
): VegaLiteRenderOptions {
  return sharedVegaOpts(
    sourceOf(ctx, ctx.vegaLiteDirectiveStateMap),
    sourceLine,
    fenceOpts,
    ctx.options[OPTION_ODT_DIAGRAM_THEMES] !== false,
  );
}

export function ensureAutoStyle(
  ctx: OdtBuildContext,
  name: string,
  xml: string,
): void {
  if (!ctx.autoStyles.has(name)) {
    ctx.autoStyles.set(name, xml);
  }
}

export function addRasterImage(
  ctx: OdtBuildContext,
  data: Uint8Array,
  widthPx: number,
  heightPx: number,
  graphicStyle = "fr1",
  cacheKey?: string,
): string {
  const name = `Pictures/image${ctx.imageCounter.n++}.png`;
  // `cacheKey` is the logical image identity (its markdown/HTML source) so
  // a replacement raster supersedes the entry it replaces and later
  // references reuse it. Without one, the image is synthesized and keyed
  // by its own package name, which is unique by construction.
  ctx.images.set(cacheKey ?? name, {
    name,
    mime: "image/png",
    data,
    widthPx,
    heightPx,
  });
  let sizeAttrs = "";
  if (widthPx > 0 && heightPx > 0) {
    sizeAttrs = ` svg:width="${(widthPx / 96).toFixed(4)}in" svg:height="${(heightPx / 96).toFixed(4)}in"`;
  }
  return `<draw:frame draw:style-name="${graphicStyle}" draw:name="${escapeXml(name)}" text:anchor-type="as-char"${sizeAttrs} draw:z-index="0"><draw:image xlink:href="${escapeXml(name)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad" draw:mime-type="image/png"/></draw:frame>`;
}

export function addSvgImage(
  ctx: OdtBuildContext,
  svgXml: string,
  dims: { width: number; height: number },
): string {
  const bytes = new TextEncoder().encode(svgXml);
  const name = `Pictures/image${ctx.imageCounter.n++}.svg`;
  ctx.images.set(name, {
    name,
    mime: "image/svg+xml",
    data: bytes,
    widthPx: dims.width,
    heightPx: dims.height,
  });
  let sizeAttrs = "";
  if (dims.width > 0 && dims.height > 0) {
    sizeAttrs = ` svg:width="${(dims.width / 96).toFixed(4)}in" svg:height="${(dims.height / 96).toFixed(4)}in"`;
  }
  return `<draw:frame draw:style-name="fr1" draw:name="${escapeXml(name)}" text:anchor-type="as-char"${sizeAttrs} draw:z-index="0"><draw:image xlink:href="${escapeXml(name)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad" draw:mime-type="image/svg+xml"/></draw:frame>`;
}

export async function tryRasterizeSvg(
  ctx: OdtBuildContext,
  svgXml: string,
  dims: { width: number; height: number },
  srcLabel: string,
  cacheKey?: string,
): Promise<string | null> {
  if (!ctx.rasterizeSvgFlag) return null;
  if (dims.width <= 0 || dims.height <= 0) {
    ctx.warnings.push(
      `SVG ${srcLabel}: cannot rasterize without dimensions; embedded as vector SVG.`,
    );
    return null;
  }
  try {
    const png = await rasterizeSvg(
      svgXml,
      dims.width,
      dims.height,
      ctx.rasterScale,
    );
    return addRasterImage(ctx, png, dims.width, dims.height, "fr1", cacheKey);
  } catch (err) {
    ctx.warnings.push(
      `SVG ${srcLabel} rasterization failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

/**
 * Natural page-space width of a display math block for layout measurement.
 * Uses the same option resolution and raster settings as `renderMathObject`,
 * but lays the formula out at its intrinsic size.
 */
export async function measureMathObjectWidth(
  ctx: OdtBuildContext,
  tex: string,
  renderOpts: MathmlRenderOptions,
  kind: "inline" | "block" = "block",
): Promise<number> {
  const display = kind === "block";
  const pngOpts = {
    tex,
    displayMode: display,
    resolution: ctx.rasterScale,
    targetFontSize: ctx.mathTargetFontSize * (ctx.cell?.scale ?? 1),
    ...(display
      ? {
          layoutWidthPx: ODT_PAGE_CONTENT_WIDTH_PX,
          intrinsicDisplay: true as const,
          compactDisplay: true,
        }
      : {}),
    ...renderOpts,
  };
  if (ctx.rasterizeMath) {
    try {
      const { widthPx } = await renderMathToPng(pngOpts);
      if (widthPx > 0) return widthPx;
    } catch {
      // Fall through to the layout measurement below.
    }
  }
  return measureMathIntrinsicWidth(pngOpts);
}

export async function renderMathObject(
  ctx: OdtBuildContext,
  kind: "inline" | "block",
  tex: string,
  renderOpts: MathmlRenderOptions,
): Promise<string> {
  const display = kind === "block";
  const label = display ? "Block" : "Inline";
  const mathParagraphStyle = S.mathDisplay(renderOpts.align ?? "center");
  const frameOf = (frame: string): string =>
    display
      ? `      <text:p text:style-name="${mathParagraphStyle}">${frame}</text:p>`
      : frame;

  if (ctx.rasterizeMath) {
    try {
      const { png, widthPx, heightPx } = await renderMathToPng({
        tex,
        displayMode: display,
        resolution: ctx.rasterScale,
        // §7.5: a scaled layout cell folds its scale into the capture
        // target (never a bitmap upscale); line-breaking width is the
        // *unscaled* cell width.
        targetFontSize: ctx.mathTargetFontSize * (ctx.cell?.scale ?? 1),
        ...(display
          ? {
              layoutWidthPx: ctx.cellContentWidthPx ?? undefined,
              // Untagged display math shrink-wraps to its formula (the
              // paragraph style owns alignment); tagged math stays in the
              // layout box so its number sits at the content edge. Compact
              // vertical framing keeps the frame to the formula's line box.
              intrinsicDisplay: "auto" as const,
              compactDisplay: true,
            }
          : {}),
        ...renderOpts,
      });
      const { frameWidthPx, frameHeightPx } = fitFrameToPage(
        widthPx,
        heightPx,
        ctx.cellContentWidthPx ?? undefined,
      );
      // "Formula" centers inline frames vertically; "fr1" leaves block
      // frames to the Math_20_Display paragraph (aligned per the math
      // `align` option).
      return frameOf(
        addRasterImage(
          ctx,
          png,
          frameWidthPx,
          frameHeightPx,
          display ? "fr1" : "Formula",
        ),
      );
    } catch (err) {
      ctx.warnings.push(
        `${label} math rasterization failed (${err instanceof Error ? err.message : String(err)}); embedded as native formula.`,
      );
    }
  }

  try {
    // §7.5: native formulas scale via the KaTeX base size multiplier.
    const cellScale = ctx.cell?.scale ?? 1;
    const mathmlOpts: MathmlRenderOptions =
      cellScale !== 1
        ? { ...renderOpts, fontsize: (renderOpts.fontsize ?? 1) * cellScale }
        : renderOpts;
    const mathMl = renderMathToMathml(tex, display, mathmlOpts);
    const objId = `Object ${++ctx.mathCounter.n}`;
    ctx.mathObjects.push({ id: objId, mathml: mathMl });
    return frameOf(
      `<draw:frame draw:style-name="Formula" draw:name="${objId}" text:anchor-type="as-char" draw:z-index="0"><draw:object xlink:href="./${objId}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`,
    );
  } catch {
    ctx.warnings.push(
      `${label} math rendering failed for: ${tex.slice(0, 50)}…`,
    );
    return display
      ? `      <text:p text:style-name="${S.body}">${escapeXml(tex)}</text:p>`
      : escapeXml(tex);
  }
}
