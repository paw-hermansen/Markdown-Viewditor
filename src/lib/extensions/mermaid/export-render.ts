/**
 * Mermaid export rendering: the standalone-SVG variants behind ODT/DOCX
 * ({@link renderMermaidSvgForExport}) and the typeset PDF
 * ({@link renderMermaidSvgForTypst}). Both share
 * `renderMermaidSvgForVariant` — cache-fill for one diagram plus the
 * per-call tail (paint flattening, id namespacing, explicit width/height,
 * the concrete font stack) — on top of the engine in renderer.ts (module
 * loading, theme init, the raw-SVG cache, the post-processing chain).
 *
 * These functions deliberately run load/initialize OUTSIDE the guarded
 * region: a load or init failure propagates to the caller uncached and is
 * retried on the next call. The viewer pass loads/initializes inside its
 * guard instead (see `preRenderMermaidBlocksPass` in renderer.ts), so one
 * load failure can poison the whole pass without retrying.
 */
import { bakeSvgTextStyles } from "$lib/export/svg-fonts";
import { getAppTheme, type AppThemeInfo } from "$lib/utils/diagram-colors";
import {
  cacheKey,
  diagramRenderWidth,
  ensureInitialized,
  ensureLoaded,
  EXPORT_FONT_FAMILY,
  ERROR,
  removeMermaidTempElements,
  renderDiagramSvg,
  takeRenderId,
  takeWrapperId,
  svgCache,
} from "./renderer";
import { categoryPaletteFor } from "./repairs";
import { materializeSvgPaint } from "./svg-paint";
import { namespaceSvgIds, normalizeSvgForNaturalSize } from "./svg-utils";
import { resolveMermaidTheme } from "./theme";

/**
 * Render a Mermaid diagram to a standalone SVG for export pipelines (ODT).
 *
 * Uses an export-specific Mermaid config so the SVG survives consumers
 * that are not a live HTML document (LibreOffice svgio, usvg/resvg, and
 * `Image`-based SVG rasterization):
 *   - `htmlLabels: true` plus `convertForeignObjectLabels` — labels are
 *     rendered with the viewer's HTML label layout (the reference the user
 *     sees on screen) and then rewritten into `<text>/<tspan>` measured
 *     from that layout. Mermaid's own `htmlLabels: false` text dialect is
 *     deliberately NOT used: it misplaces node labels (see fo-labels.ts).
 *   - concrete `fontFamily` — `font-family: inherit` has no parent in a
 *     standalone SVG and is dropped or mis-resolved.
 *   - `materializeSvgFonts` then copies the font stack onto every
 *     `<text>/<tspan>` as a presentation attribute, which LibreOffice
 *     honors more reliably than Mermaid's class/descendant CSS.
 *   - `materializeSvgPaint` flattens Mermaid's `<style>` paint (fills,
 *     strokes, fonts) into presentation attributes and drops the
 *     `<style>` block: LibreOffice's svgio does not support CSS
 *     combinators (tdf#129356) and would otherwise paint every shape
 *     with the SVG defaults (`fill: black`, `stroke: none`) — black node
 *     boxes, missing edge lines, black fill wedges on curved edges.
 *
 * Theme resolution honors the `options.documentThemes` flag (the ODT/DOCX
 * "keep the document's diagram themes" dialog option, default on): stock
 * pins render as pinned in every state, while the app-derived schemes
 * export either as the document resolves them — the theme's LIGHT FORM
 * (lightProjection: the theme's accent family on a fixed light page, so a
 * dark theme prints as its light form and never washed-out on white) — or,
 * the option off, in Mermaid's light "default" theme for a fully neutral
 * artifact. Captured label math
 * follows that theme too: its bitmaps are inked with the theme's text
 * colour, not the app viewer's (see `postProcessSvg` in renderer.ts /
 * .agents/guides/math-mermaid.md, "Mermaid Label Math Ink"). The raw SVG
 * (with labels
 * already converted) is cached under an export-variant key so it is never
 * mixed up with the viewer's foreignObject output. IDs are namespaced per
 * call so several diagrams can coexist in one exported document, and the
 * SVG is normalized to explicit width/height so dimension sniffing never
 * sees percentage sizes.
 *
 * `options` are the diagram's resolved host options (`maxWidth`,
 * `fitToWidth`); the diagram is laid out for the width the viewer displays
 * it at ({@link diagramRenderWidth}) so exports match the screen — this is
 * what keeps gantt charts from being rebuilt at the window width.
 *
 * @throws If Mermaid fails to load or render the source.
 */
export async function renderMermaidSvgForExport(
  content: string,
  options: Record<string, unknown> = {},
): Promise<string> {
  return renderMermaidSvgForVariant(content, options, {
    // The real app theme: its accent hue is the export's color family
    // (lightProjection — theme.ts) and its identity keys the render cache.
    appTheme: getAppTheme(),
    variant: "export",
    renderIdPrefix: "mmd-export-",
    namespacePrefix: "mmd-exp-",
    materializeFonts: true,
    materializePaint: true,
  });
}

/**
 * Render a Mermaid diagram for the typeset PDF export (plan §5.5).
 *
 * Same pipeline as {@link renderMermaidSvgForExport} — label conversion
 * via `convertForeignObjectLabels` (the *only* label pass; it must see
 * live KaTeX and captures it into `<image>` itself), then
 * `materializeSvgPaint`/`materializeSvgFonts`, per-call id namespacing,
 * explicit width/height — but **theme-aware** like the print variant
 * (`getAppTheme()`): dark themes get dark diagrams on the dark page fill
 * instead of the neutral light export look. Label math ink follows the
 * diagram theme (`labelInk: "theme"`). Consumers with partial CSS support
 * (usvg/resvg — the Typst SVG renderer) get fully materialized paint and
 * fonts.
 */
export async function renderMermaidSvgForTypst(
  content: string,
  options: Record<string, unknown> = {},
  renderWidthPx?: number,
): Promise<string> {
  return renderMermaidSvgForVariant(content, options, {
    appTheme: getAppTheme(),
    variant: "typst",
    renderIdPrefix: "mmd-typst-",
    namespacePrefix: "mmd-typst-",
    materializeFonts: true,
    materializePaint: true,
    bakeTextStyles: true,
    ...(typeof renderWidthPx === "number" &&
    Number.isFinite(renderWidthPx) &&
    renderWidthPx > 0
      ? { renderWidthPx }
      : {}),
  });
}

/**
 * The shared pipeline behind {@link renderMermaidSvgForExport} and
 * {@link renderMermaidSvgForTypst}: cache-fill for one diagram plus the
 * per-call tail (paint flattening for export, id namespacing, explicit
 * width/height, and for export the concrete font stack). The two families
 * differ only in config family / theme (see `ensureInitialized` in
 * renderer.ts), the render-id and id-namespace prefixes, and whether fonts
 * and paint are materialized.
 *
 * The raw SVG (labels already converted) is cached under the variant's key
 * so it is never mixed up with the viewer's foreignObject output. A cached
 * ERROR is retried — each caller has its own per-diagram fallback (ODT
 * exports the source code) — while a failed render sweeps the temp
 * containers, caches ERROR, and throws a normalized Error. Captured label
 * math bakes in the diagram theme's ink (`postProcessSvg` in renderer.ts).
 */
async function renderMermaidSvgForVariant(
  content: string,
  options: Record<string, unknown>,
  cfg: {
    /**
     * App theme for theme-aware variants (typst) and for the export
     * variant's light projection: the accent hue (the export's color
     * family) and the theme identity (the render cache key).
     */
    appTheme: AppThemeInfo;
    variant: "export" | "typst";
    /** Prefix of this render's Mermaid render id (`mmd-export-` / `mmd-print-`). */
    renderIdPrefix: string;
    /** Prefix of the per-call id namespace (`mmd-exp-` / `mmd-print-`). */
    namespacePrefix: string;
    /** Export only: copy the concrete font stack onto the text shapes. */
    materializeFonts: boolean;
    /**
     * Export only: flatten the `<style>` CSS into presentation attributes
     * (`materializeSvgPaint`) so consumers with partial CSS support
     * (LibreOffice svgio, usvg/resvg) still paint the diagram correctly.
     */
    materializePaint: boolean;
    /**
     * Export only: bake the browser-resolved text styles (font sizes and
     * generic-family resolution — see svg-fonts.ts) into the text elements
     * before paint materialization. The typeset PDF sets this.
     */
    bakeTextStyles?: boolean;
    /** Optional pinned layout width (Viewer PNG download matches the
     * on-screen diagram even if the window resized since the render). */
    renderWidthPx?: number;
  },
): Promise<string> {
  const renderWidth = cfg.renderWidthPx ?? diagramRenderWidth(options);
  // Same resolution as the viewer paths (theme.ts) — stock themes and native
  // pins render unmodified here too; the schemes follow the app theme
  // (typeset) or the export pipeline's "keep the document's themes" option
  // (`options.documentThemes` — the ODT/DOCX dialog checkbox, default on:
  // the scheme look from the fixed light skin; off: Mermaid's light
  // `default` for every diagram).
  const resolution = resolveMermaidTheme({
    themeOption: options.theme,
    content,
    appTheme: cfg.appTheme,
    variant: cfg.variant,
    documentThemes: options.documentThemes !== false,
  });
  const key = cacheKey(content, resolution.key, renderWidth, cfg.variant);
  let raw = svgCache.get(key);
  if (raw === ERROR) raw = undefined;

  if (!raw) {
    const mod = await ensureLoaded();
    await ensureInitialized(mod, resolution, cfg.variant, renderWidth);
    try {
      raw = await renderDiagramSvg(mod, {
        content,
        renderId: `${cfg.renderIdPrefix}${takeRenderId()}`,
        labelPass: "convert",
        darkTheme: resolution.dark,
        categoryPalette: categoryPaletteFor(resolution),
      });
      svgCache.set(key, raw);
    } catch (err) {
      removeMermaidTempElements();
      svgCache.set(key, ERROR);
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  // Font baking must see the un-flattened `<style>` (its class rules are
  // the cascade browsers render); everything after is attribute-only.
  const baked = cfg.bakeTextStyles ? bakeSvgTextStyles(raw) : raw;

  // Paint flattening (export only) must see the un-namespaced ids the
  // `<style>` selectors reference; the `url(#…)` values it writes are
  // rewritten by the namespacing pass like any other attribute.
  const painted = cfg.materializePaint ? materializeSvgPaint(baked) : baked;
  const svg = normalizeSvgForNaturalSize(
    namespaceSvgIds(painted, `${cfg.namespacePrefix}${takeWrapperId()}`),
  );
  return cfg.materializeFonts ? materializeSvgFonts(svg) : svg;
}

/**
 * Make text survive standalone SVG consumers. Mermaid emits `font-family`
 * only in CSS class/descendant rules (and used `inherit` for the viewer);
 * LibreOffice's svgio and usvg don't reliably apply those to `<text>`.
 * This pass (1) replaces the CSS-wide keyword `inherit` with the concrete
 * export stack and (2) copies that stack onto every `<text>`/`<tspan>` as
 * a presentation attribute, which all three consumers honor.
 */
function materializeSvgFonts(svg: string): string {
  let out = svg.replace(
    /font-family\s*:\s*inherit\b/gi,
    `font-family: ${EXPORT_FONT_FAMILY}`,
  );
  // Presentation attribute on the text shapes themselves. Skip tags that
  // already carry one so we never override a more specific Mermaid style.
  out = out.replace(
    /<(text|tspan)\b([^>]*?)(\/?)>/gi,
    (_tag, name: string, attrs: string, slash: string) => {
      if (/\sfont-family\s*=/i.test(attrs)) return _tag;
      return `<${name}${attrs} font-family="${EXPORT_FONT_FAMILY}"${slash}>`;
    },
  );
  return out;
}
