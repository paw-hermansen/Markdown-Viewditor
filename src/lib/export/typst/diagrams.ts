/**
 * Fence languages → rendered diagrams for the typeset PDF export.
 *
 * One hook per language family (mirroring the ODT exporter's fence
 * dispatch, plan §5.5), all feeding a shared SVG embed:
 *
 * - **Mermaid** — `renderMermaidSvgForTypst` (the theme-aware export
 *   variant; label conversion + paint/font materialization happen there);
 *   neutral output renders through `renderMermaidSvgForExport` instead
 *   (the neutral light look).
 * - **SMILES** — `renderSmilesSvg` with `theme=auto` *unforced*: unlike the
 *   neutral ODT/DOCX exports (which pin auto→light), the typeset PDF is
 *   theme-capable, so `resolveSmilesOptions` resolves auto to the active
 *   viewer theme — except in neutral output (`ctx.neutralStyle`), which
 *   pins auto→light like the neutral exports.
 * - **Vega-Lite** — `renderVegaLiteSvgForTypst` (viewer theme + concrete
 *   export font), local image hrefs inlined to data: URIs first; neutral
 *   output renders through `renderVegaLiteSvgForExport`.
 *
 * Sizing is the shared exporter frame math (`../dimensions.ts`) bound to
 * the page content width — never `width: 100%` — emitted as
 * `#align(…, block(breakable: false, image(…)))` so a diagram is never
 * split across pages. Render failures render the viewer's styled error
 * block (red source in a red-bordered frame + message — the
 * `.mermaid-error` look) with a warning; `null` is reserved for
 * non-diagram languages (the caller then emits a code block).
 *
 * PNG fallback valve: an SVG outside the "Typst-safe profile" (plan §5.6 —
 * `foreignObject`, external references) is rasterized with `rasterizeSvg`
 * (svg-rasterize.ts) instead — NOT `captureElementToPng`, whose
 * data-URI-Image SVG path WebKitGTK refuses to decode.
 */
import {
  extractBraceAttrs,
  parseAttrString,
  validateExplicitFenceOptions,
} from "$lib/extensions/fence-options";
import { mergeOptions } from "$lib/extensions/directive-merge";
import type { FenceOptionSchema } from "$lib/extensions/types";
import { lookupDirectiveState } from "$lib/extensions/directives";
import { MERMAID_OPTIONS_SCHEMA } from "$lib/extensions/mermaid/schema";
import {
  renderMermaidSvgForExport,
  renderMermaidSvgForTypst,
} from "$lib/extensions/mermaid/renderer";
import { SMILES_OPTIONS_SCHEMA } from "$lib/extensions/smiles/schema";
import {
  ensureSmilesLoaded,
  renderSmilesSvg,
  resolveSmilesOptions,
} from "$lib/extensions/smiles/renderer";
import {
  narrowVegaLiteOptions,
  VEGA_LITE_OPTIONS_SCHEMA,
} from "$lib/extensions/vega-lite/schema";
import {
  ensureVegaLoaded,
  renderVegaLiteSvgForExport,
  renderVegaLiteSvgForTypst,
} from "$lib/extensions/vega-lite/renderer";
import { inlineSvgImageHrefs } from "$lib/export/svg-images";
import { rasterizeSvg } from "$lib/export/svg-rasterize";
import {
  computeMermaidFrameDims,
  computeVegaLiteFrameDims,
  fitFrameToPage,
  type FrameDims,
} from "../dimensions";
import { sniffSvgDimensions } from "../images";
import type { TypstBuildContext } from "./context";
import { renderErrorBlock } from "./error";
import { normalizeSvgForUsvg } from "./svg-normalize";
import { stringLiteral } from "./esc";
import { TYPST_PAGE_CONTENT_WIDTH_PX, pxToPt } from "./geometry";

const RASTER_SCALE = 2;

/** Fence languages with a rendered-diagram hook. */
export function isDiagramLanguage(language: string): boolean {
  const lang = language.trim().toLowerCase().split(/\s+/)[0];
  return (
    lang === "mermaid" ||
    lang === "smiles" ||
    lang === "smi" ||
    lang === "vega-lite" ||
    lang === "vegalite"
  );
}

export function fenceAttrs(
  language: string,
  schema: FenceOptionSchema,
): Record<string, unknown> {
  const rawAttrs = extractBraceAttrs(language);
  if (!rawAttrs) return {};
  return validateExplicitFenceOptions(parseAttrString(rawAttrs), schema);
}

function mergedOptions(
  schema: FenceOptionSchema,
  stateMap: Array<[number, Record<string, unknown>]>,
  sourceLine: number,
  language: string,
): Record<string, unknown> {
  return mergeOptions(
    schema,
    lookupDirectiveState(stateMap, sourceLine),
    fenceAttrs(language, schema),
  );
}

/** Why this SVG must be rasterized instead of embedded as vector, if ever. */
export function svgRasterFallbackReason(svgXml: string): string | null {
  if (/<foreignObject\b/i.test(svgXml)) return "contains foreignObject";
  if (/\b(?:xlink:)?href\s*=\s*["'](?!data:|#)/i.test(svgXml)) {
    return "references external resources";
  }
  return null;
}

function typstAlign(align: unknown): string {
  return align === "left" || align === "start"
    ? "start"
    : align === "right" || align === "end"
      ? "end"
      : "center";
}

/** Shared diagram embed: `#align(…, block(breakable: false, image(…)))`. */
async function embedSvgDiagram(
  ctx: TypstBuildContext,
  svgXml: string,
  dims: { width: number; height: number },
  frame: FrameDims,
  align: unknown,
  label: string,
): Promise<string> {
  // usvg/resvg semantics fix-up (black-ink and em/ex sizing traps) —
  // ctx.mathColor is the theme text ink, what browsers painted from.
  svgXml = normalizeSvgForUsvg(svgXml, ctx.mathColor);
  let name: string | null = null;
  const widthPx = frame.frameWidthPx;
  const heightPx = frame.frameHeightPx;

  const reason = svgRasterFallbackReason(svgXml);
  if (reason) {
    // PNG fallback valve — `rasterizeSvg`, never `captureElementToPng`
    // (WebKitGTK refuses to decode SVG data-URI Images).
    try {
      const png = await rasterizeSvg(
        svgXml,
        Math.max(1, Math.round(widthPx)),
        Math.max(1, Math.round(heightPx)),
        RASTER_SCALE,
      );
      name = `image${ctx.imageCounter.n++}.png`;
      ctx.assets.set(name, png);
      ctx.warnings.push(`${label}: embedded as PNG (${reason}).`);
    } catch (err) {
      ctx.warnings.push(
        `${label}: PNG fallback failed (${err instanceof Error ? err.message : String(err)}); embedded as vector SVG.`,
      );
    }
  }
  if (name === null) {
    name = `image${ctx.imageCounter.n++}.svg`;
    ctx.assets.set(name, new TextEncoder().encode(svgXml));
  }

  const size =
    dims.width > 0 && dims.height > 0
      ? `width: ${pxToPt(widthPx).toFixed(2)}pt, height: ${pxToPt(heightPx).toFixed(2)}pt`
      : "";
  return `#align(${typstAlign(align)}, block(breakable: false, image(${stringLiteral(name)}${size ? `, ${size}` : ""}, alt: ${stringLiteral(label)})))`;
}

/**
 * Render one fence to diagram markup. Returns null when the language is
 * not a diagram language, or when rendering failed (warnings recorded) —
 * the caller then falls back to the fence's source code, like ODT.
 */
export async function renderDiagramFence(
  language: string,
  content: string,
  sourceLine: number,
  ctx: TypstBuildContext,
): Promise<string | null> {
  const lang = language.trim().toLowerCase().split(/\s+/)[0];

  if (lang === "mermaid") {
    const label = `mermaid(token@${sourceLine})`;
    const merged = mergedOptions(
      MERMAID_OPTIONS_SCHEMA,
      ctx.mermaidDirectiveStateMap,
      sourceLine,
      language,
    );
    const opts = {
      align: typeof merged.align === "string" ? merged.align : "center",
      maxWidth: typeof merged.maxWidth === "number" ? merged.maxWidth : 800,
      fitToWidth:
        typeof merged.fitToWidth === "boolean" ? merged.fitToWidth : true,
    };
    try {
      // Neutral output uses the export variant (Mermaid's light "default"
      // theme — the neutral ODT/DOCX look); otherwise the theme-aware
      // typeset variant (dark themes get dark diagrams on the dark page).
      const svgXml = ctx.neutralStyle
        ? await renderMermaidSvgForExport(content, opts)
        : await renderMermaidSvgForTypst(content, opts);
      const dims = sniffSvgDimensions(
        new TextEncoder().encode(svgXml),
        label,
        ctx.warnings,
      ) ?? { width: 0, height: 0 };
      const frame = computeMermaidFrameDims(
        TYPST_PAGE_CONTENT_WIDTH_PX,
        dims.width,
        dims.height,
        opts,
      );
      return await embedSvgDiagram(
        ctx,
        svgXml,
        dims,
        frame,
        opts.align,
        "mermaid diagram",
      );
    } catch (err) {
      ctx.warnings.push(
        `Mermaid rendering failed (${err instanceof Error ? err.message : String(err)}); rendered as an error block.`,
      );
      return renderErrorBlock(
        content,
        "Mermaid rendering failed",
        ctx.codeFont,
      );
    }
  }

  if (lang === "smiles" || lang === "smi") {
    const label = `smiles(token@${sourceLine})`;
    const merged = mergedOptions(
      SMILES_OPTIONS_SCHEMA,
      ctx.smilesDirectiveStateMap,
      sourceLine,
      language,
    );
    // theme=auto resolves to the active viewer theme — deliberately NOT
    // forced to light like the neutral ODT/DOCX exports (plan §5.5) —
    // except in neutral output, where auto pins to light exactly as the
    // neutral contract does (odt/media.ts): an explicitly pinned theme is
    // the writer's deliberate choice and is honored.
    const opts = resolveSmilesOptions(merged);
    if (ctx.neutralStyle && opts.theme === "auto") opts.theme = "light";
    try {
      await ensureSmilesLoaded();
      const svgXml = renderSmilesSvg(content, opts);
      const dims = sniffSvgDimensions(
        new TextEncoder().encode(svgXml),
        label,
        ctx.warnings,
      ) ?? { width: 0, height: 0 };
      // SMILES sizes include the `scale` multiplier — clamp to the page
      // like the viewer (fitFrameToPage), no viewer-to-page rescale.
      const frame = fitFrameToPage(
        TYPST_PAGE_CONTENT_WIDTH_PX,
        dims.width,
        dims.height,
      );
      return await embedSvgDiagram(
        ctx,
        svgXml,
        dims,
        frame,
        opts.align,
        "SMILES structure",
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      ctx.warnings.push(
        `SMILES rendering failed (${message}); rendered as an error block.`,
      );
      return renderErrorBlock(
        content,
        `SMILES rendering failed: ${message}`,
        ctx.codeFont,
      );
    }
  }

  if (lang === "vega-lite" || lang === "vegalite") {
    const label = `vega-lite(token@${sourceLine})`;
    const merged = mergedOptions(
      VEGA_LITE_OPTIONS_SCHEMA,
      ctx.vegaLiteDirectiveStateMap,
      sourceLine,
      language,
    );
    const opts = narrowVegaLiteOptions(merged);
    // Neutral output: pin auto→light (the SMILES `theme=auto` contract
    // above) and render with the neutral export variant.
    if (ctx.neutralStyle && opts.theme === "auto") opts.theme = "light";
    try {
      await ensureVegaLoaded();
      // theme=auto resolves via the viewer theme in the "typst" render
      // variant (not the neutral export's forced light look).
      const rendered = ctx.neutralStyle
        ? await renderVegaLiteSvgForExport(content, opts, ctx.filePath)
        : await renderVegaLiteSvgForTypst(content, opts, ctx.filePath);
      ctx.warnings.push(...rendered.warnings);
      const invoke =
        ctx.invokeImpl ??
        (async () => {
          throw new Error("no IPC available for local image reads");
        });
      const inlined = await inlineSvgImageHrefs(rendered.svg, invoke);
      ctx.warnings.push(...inlined.warnings);
      const dims = sniffSvgDimensions(
        new TextEncoder().encode(inlined.svg),
        label,
        ctx.warnings,
      ) ?? { width: 0, height: 0 };
      const frame = computeVegaLiteFrameDims(
        TYPST_PAGE_CONTENT_WIDTH_PX,
        dims.width,
        dims.height,
        opts,
      );
      return await embedSvgDiagram(
        ctx,
        inlined.svg,
        dims,
        frame,
        opts.align,
        "Vega-Lite chart",
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      ctx.warnings.push(
        `Vega-Lite rendering failed (${message}); rendered as an error block.`,
      );
      return renderErrorBlock(
        content,
        `Vega-Lite rendering failed: ${message}`,
        ctx.codeFont,
      );
    }
  }

  return null;
}
