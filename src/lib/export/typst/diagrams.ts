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

import { MERMAID_OPTIONS_SCHEMA } from "$lib/extensions/mermaid/schema";
import { isSourceOnlyFence } from "$lib/extensions/fence-options";
import {
  renderMermaidSvgForExport,
  renderMermaidSvgForTypst,
} from "$lib/extensions/mermaid/renderer";
import { SMILES_OPTIONS_SCHEMA } from "$lib/extensions/smiles/schema";
import {
  ensureSmilesLoaded,
  renderSmilesSvg,
  type SmilesRenderOptions,
} from "$lib/extensions/smiles/renderer";
import {
  VEGA_LITE_OPTIONS_SCHEMA,
  type VegaLiteRenderOptions,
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
import { renderDiagramFence as runDiagramFence } from "../diagram-fence";
import {
  buildMermaidOptions,
  buildSmilesOptions,
  buildVegaLiteOptions,
  type FenceOptionSource,
  type MermaidExportOptions,
} from "../resolve-options";
import type { TypstBuildContext } from "./context";
import { renderErrorBlock } from "./error";
import { normalizeSvgForUsvg } from "./svg-normalize";
import { TYPST_PAGE_CONTENT_WIDTH_PX } from "./geometry";
import { imageRef } from "./image";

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

/** The namespace's directive map plus the cell's fallbacks (§6.3). */
function sourceOf(
  ctx: TypstBuildContext,
  directiveStateMap: Array<[number, Record<string, unknown>]>,
): FenceOptionSource {
  return {
    directiveStateMap,
    cell: ctx.cell,
  };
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

  // The sniffed dims gate the size (`width`/`height` always travel
  // together — a half-known size would let Typst rescale the asset).
  const sized = dims.width > 0 && dims.height > 0;
  return `#align(${typstAlign(align)}, block(breakable: false, ${imageRef({ name, widthPx: sized ? widthPx : undefined, heightPx: sized ? heightPx : undefined, alt: label })}))`;
}

/**
 * Render one fence to diagram markup via the shared diagram-fence pipeline
 * (export/diagram-fence.ts): options → SVG → sniffed dims → page-fitted
 * frame → `#align(…, block(…))`. Returns null when the language is not a
 * diagram language. Render failures render the viewer's styled error block
 * (plan §5.5) with a warning.
 */
export async function renderDiagramFence(
  language: string,
  content: string,
  sourceLine: number,
  ctx: TypstBuildContext,
): Promise<string | null> {
  // `{source}` fences show their source as code; never enter the diagram
  // renderers (the caller leaves them as code blocks).
  if (isSourceOnlyFence(language)) return null;
  const lang = language.trim().toLowerCase().split(/\s+/)[0];

  if (lang === "mermaid") {
    return runDiagramFence<MermaidExportOptions, FrameDims>({
      family: "Mermaid",
      label: `mermaid(token@${sourceLine})`,
      content,
      fenceInfo: language,
      schema: MERMAID_OPTIONS_SCHEMA,
      sourceLine,
      warnings: ctx.warnings,
      failureNote: "rendered as an error block",
      onFailure: () =>
        renderErrorBlock(content, "Mermaid rendering failed", ctx.codeFont),
      hooks: {
        resolveOptions: (line, fenceOpts) =>
          buildMermaidOptions(
            sourceOf(ctx, ctx.mermaidDirectiveStateMap),
            line,
            fenceOpts,
            true,
          ),
        render: (src, opts) =>
          // Neutral output uses the export variant (Mermaid's light
          // "default" theme — the neutral ODT/DOCX look); otherwise the
          // theme-aware typeset variant (dark themes get dark diagrams on
          // the dark page).
          ctx.neutralStyle
            ? renderMermaidSvgForExport(src, opts)
            : renderMermaidSvgForTypst(src, opts),
        frame: (dims, opts) =>
          computeMermaidFrameDims({
            pageContentWidthPx: TYPST_PAGE_CONTENT_WIDTH_PX,
            availableWidthPx:
              ctx.cellContentWidthPx ?? TYPST_PAGE_CONTENT_WIDTH_PX,
            naturalWidthPx: dims.width,
            naturalHeightPx: dims.height,
            maxWidth: opts.maxWidth,
            fitToWidth: opts.fitToWidth,
          }),
        embed: (svgXml, frame, dims, opts) =>
          embedSvgDiagram(
            ctx,
            svgXml,
            dims,
            frame,
            opts.align,
            "mermaid diagram",
          ),
      },
    });
  }

  if (lang === "smiles" || lang === "smi") {
    return runDiagramFence<SmilesRenderOptions, FrameDims>({
      family: "SMILES",
      label: `smiles(token@${sourceLine})`,
      content,
      fenceInfo: language,
      schema: SMILES_OPTIONS_SCHEMA,
      sourceLine,
      warnings: ctx.warnings,
      failureNote: "rendered as an error block",
      onFailure: (message) =>
        renderErrorBlock(
          content,
          `SMILES rendering failed: ${message}`,
          ctx.codeFont,
        ),
      hooks: {
        // theme=auto resolves to the active viewer theme — deliberately NOT
        // forced to light like the neutral ODT/DOCX exports (plan §5.5) —
        // except in neutral output, which pins auto→light like they do.
        resolveOptions: (line, fenceOpts) =>
          buildSmilesOptions(
            sourceOf(ctx, ctx.smilesDirectiveStateMap),
            line,
            fenceOpts,
            { autoTheme: ctx.neutralStyle ? "light" : "keep" },
          ),
        render: async (src, opts) => {
          await ensureSmilesLoaded();
          return renderSmilesSvg(src, opts);
        },
        // SMILES sizes include the `scale` multiplier — clamp to the content
        // column (the cell's width inside layout, plan §7.2) like the viewer
        // (fitFrameToPage), no viewer-to-page rescale.
        frame: (dims) =>
          fitFrameToPage(
            ctx.cellContentWidthPx ?? TYPST_PAGE_CONTENT_WIDTH_PX,
            dims.width,
            dims.height,
          ),
        embed: (svgXml, frame, dims, opts) =>
          embedSvgDiagram(
            ctx,
            svgXml,
            dims,
            frame,
            opts.align,
            "SMILES structure",
          ),
      },
    });
  }

  if (lang === "vega-lite" || lang === "vegalite") {
    return runDiagramFence<VegaLiteRenderOptions, FrameDims>({
      family: "Vega-Lite",
      label: `vega-lite(token@${sourceLine})`,
      content,
      fenceInfo: language,
      schema: VEGA_LITE_OPTIONS_SCHEMA,
      sourceLine,
      warnings: ctx.warnings,
      failureNote: "rendered as an error block",
      onFailure: (message) =>
        renderErrorBlock(
          content,
          `Vega-Lite rendering failed: ${message}`,
          ctx.codeFont,
        ),
      hooks: {
        // Neutral output renders through the export variant: the adaptive
        // voices in the app theme's light form, fixed themes as pinned (the
        // ODT/DOCX "keep the document's diagram themes" default). The
        // "Theme" output style keeps the viewer's theme resolution instead —
        // dark themes get dark charts on the dark page (plan §5.5).
        resolveOptions: (line, fenceOpts) =>
          buildVegaLiteOptions(
            sourceOf(ctx, ctx.vegaLiteDirectiveStateMap),
            line,
            fenceOpts,
            true,
          ),
        render: async (src, opts) => {
          await ensureVegaLoaded();
          const rendered = ctx.neutralStyle
            ? await renderVegaLiteSvgForExport(src, opts, ctx.filePath)
            : await renderVegaLiteSvgForTypst(src, opts, ctx.filePath);
          ctx.warnings.push(...rendered.warnings);
          const invoke =
            ctx.invokeImpl ??
            (async () => {
              throw new Error("no IPC available for local image reads");
            });
          const inlined = await inlineSvgImageHrefs(rendered.svg, invoke);
          ctx.warnings.push(...inlined.warnings);
          return inlined.svg;
        },
        // The chart's scale (fence × cell) is already applied by
        // `renderVegaLiteSvgForTypst` — a viewBox-fitted vector resize — so
        // the sniffed dims here are the scaled logical dims (§7.5).
        frame: (dims, opts) =>
          computeVegaLiteFrameDims({
            pageContentWidthPx: TYPST_PAGE_CONTENT_WIDTH_PX,
            availableWidthPx:
              ctx.cellContentWidthPx ?? TYPST_PAGE_CONTENT_WIDTH_PX,
            naturalWidthPx: dims.width,
            naturalHeightPx: dims.height,
            fitToWidth: opts.fitToWidth,
          }),
        embed: (svgXml, frame, dims, opts) =>
          embedSvgDiagram(
            ctx,
            svgXml,
            dims,
            frame,
            opts.align,
            "Vega-Lite chart",
          ),
      },
    });
  }

  return null;
}
