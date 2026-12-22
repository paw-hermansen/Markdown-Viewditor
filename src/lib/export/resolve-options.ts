import type { FenceOptionSchema } from "$lib/extensions/types";
import { lookupDirectiveState } from "$lib/extensions/directives";
import { mergeOptions } from "$lib/extensions/directive-merge";
import {
  applyCellFallbacks,
  type CellFallback,
} from "$lib/extensions/cell-fallback";
import {
  KATEX_OPTIONS_SCHEMA,
  resolveMathAlign,
} from "$lib/extensions/katex/renderer";
import type { MathmlRenderOptions } from "./math-render";
import { MERMAID_OPTIONS_SCHEMA } from "$lib/extensions/mermaid/schema";
import {
  resolveSmilesOptions,
  type SmilesRenderOptions,
} from "$lib/extensions/smiles/renderer";
import { SMILES_OPTIONS_SCHEMA } from "$lib/extensions/smiles/schema";
import {
  narrowVegaLiteOptions,
  VEGA_LITE_OPTIONS_SCHEMA,
  type VegaLiteRenderOptions,
} from "$lib/extensions/vega-lite/schema";

/**
 * What fence-option resolution needs from an export build context: the
 * cumulative directive-state entries for the fence's namespace, plus the
 * enclosing layout cell's fallbacks (§6.3) as ONE `CellFallback` object —
 * the same transport shape the viewer reads off fence tokens
 * (`_cellAlign`/`_cellScale`/`_cellOverflow` meta → `cellFallbackFromToken`).
 * `OdtBuildContext`, `DocxBuildContext`, and `TypstBuildContext` all carry
 * these fields.
 */
export interface FenceOptionSource {
  directiveStateMap: Array<[number, Record<string, unknown>]>;
  /** The enclosing layout cell's fallbacks (§6.3) — the one transport. */
  cell?: CellFallback;
  /**
   * @deprecated Legacy scalar spelling of `cell`, kept only for
   * `export/typst/math.ts` (outside this phase's file set) until it passes
   * `cell: ctx.cell`. `cell` wins when both are set.
   */
  cellAlign?: unknown;
  /** @deprecated See {@link FenceOptionSource.cellAlign}. */
  cellScale?: unknown;
  /** @deprecated See {@link FenceOptionSource.cellAlign}. */
  cellOverflow?: unknown;
}

/**
 * Resolve one fence's options the way the viewer does (fence-resolve.ts):
 * directive state at the source line, explicit fence attrs above it, schema
 * defaults under, layout-cell fallbacks below both. Every export engine must
 * resolve through here or its output drifts from the screen.
 */
export function resolveFenceOptions(
  source: FenceOptionSource,
  schema: FenceOptionSchema,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
  opts: { alignAliasKeys?: readonly string[] } = {},
): Record<string, unknown> {
  const directiveState = lookupDirectiveState(
    source.directiveStateMap,
    sourceLine,
  );
  // One transport (`source.cell`); the scalar fallback is the legacy
  // spelling and goes away with typst/math.ts's migration.
  const fallback: CellFallback = source.cell ?? {
    align: source.cellAlign ?? null,
    scale: source.cellScale ?? null,
    overflow: source.cellOverflow ?? null,
  };
  return applyCellFallbacks(
    schema,
    mergeOptions(schema, directiveState, fenceOpts),
    fenceOpts,
    directiveState,
    fallback,
    opts.alignAliasKeys,
  );
}

/**
 * KaTeX math options from the shared merge. `fleqn` is the alias of
 * align=left, so it counts as an explicit alignment above the cell fallback
 * (the same precedence the viewer applies).
 */
export function buildMathRenderOpts(
  source: FenceOptionSource,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
): MathmlRenderOptions {
  const merged = resolveFenceOptions(
    source,
    KATEX_OPTIONS_SCHEMA,
    sourceLine,
    fenceOpts,
    { alignAliasKeys: ["fleqn"] },
  );
  const opts: MathmlRenderOptions = {};
  opts.align = resolveMathAlign(merged);
  if (merged.leqno !== undefined) opts.leqno = !!merged.leqno;
  if (merged.fleqn !== undefined) opts.fleqn = !!merged.fleqn;
  if (typeof merged.fontsize === "number" && merged.fontsize !== 1.0) {
    opts.fontsize = merged.fontsize as number;
  }
  return opts;
}

/** Mermaid host options for an export engine. */
export type MermaidExportOptions = {
  align: string;
  maxWidth: number;
  fitToWidth: boolean;
  theme: string;
  documentThemes: boolean;
};

/**
 * Mermaid options from the shared merge. `documentThemes` is the export
 * dialog's "keep the document's diagram themes" choice (option-settings.ts
 * remembers it) — the one per-engine input here.
 */
export function buildMermaidOptions(
  source: FenceOptionSource,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
  documentThemes: boolean,
): MermaidExportOptions {
  const merged = resolveFenceOptions(
    source,
    MERMAID_OPTIONS_SCHEMA,
    sourceLine,
    fenceOpts,
  );
  return {
    align: typeof merged.align === "string" ? merged.align : "center",
    maxWidth: typeof merged.maxWidth === "number" ? merged.maxWidth : 800,
    fitToWidth:
      typeof merged.fitToWidth === "boolean" ? merged.fitToWidth : true,
    // The resolved theme option rides to the renderer, which decides the
    // effective theme together with any native config.theme pin in the
    // diagram source (theme.ts) — pinned themes are honored in exports.
    theme: typeof merged.theme === "string" ? merged.theme : "quiet",
    documentThemes,
  };
}

/**
 * SMILES options from the shared merge. Neutral documents (ODT/DOCX, and
 * Typst's neutral output style) pin `theme=auto` to `light`: a dark SMILES
 * palette paints white strokes and labels on transparency, invisible on
 * the neutral page. An explicitly pinned theme is the writer's deliberate
 * choice and is honored — engines that keep the viewer theme pass
 * `autoTheme` unchanged.
 */
export function buildSmilesOptions(
  source: FenceOptionSource,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
  opts: { autoTheme?: "light" | "keep" } = {},
): SmilesRenderOptions {
  const merged = resolveFenceOptions(
    source,
    SMILES_OPTIONS_SCHEMA,
    sourceLine,
    fenceOpts,
  );
  const smilesOpts = resolveSmilesOptions(merged);
  if (opts.autoTheme === "light" && smilesOpts.theme === "auto") {
    smilesOpts.theme = "light";
  }
  return smilesOpts;
}

/**
 * Vega-Lite options from the shared merge. `documentThemes` is the same
 * export-dialog choice as Mermaid's: on renders the adaptive voices
 * (quiet/tinted) in the app theme's light form and fixed themes as pinned;
 * off flattens every chart to the neutral light look.
 */
export function buildVegaLiteOptions(
  source: FenceOptionSource,
  sourceLine: number,
  fenceOpts: Record<string, unknown> = {},
  documentThemes: boolean,
): VegaLiteRenderOptions {
  const merged = resolveFenceOptions(
    source,
    VEGA_LITE_OPTIONS_SCHEMA,
    sourceLine,
    fenceOpts,
  );
  const opts = narrowVegaLiteOptions(merged);
  opts.documentThemes = documentThemes;
  return opts;
}
