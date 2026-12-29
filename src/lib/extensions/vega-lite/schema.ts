import type { FenceOptionSchema } from "../types";
import { mergeOptions } from "../directive-merge";
import { SOURCE_OPTION } from "../fence-options";
import {
  FIXED_DIAGRAM_THEME_NAMES,
  isDiagramScheme,
  resolveFixedDiagramTheme,
  type DiagramScheme,
  type FixedDiagramTheme,
} from "$lib/utils/diagram-colors";

export type { DiagramScheme, FixedDiagramTheme };

/**
 * Fence/directive options for Vega-Lite chart blocks. Lives in its own
 * module so consumers that only need the schema (e.g. the ODT exporter)
 * don't pull in the renderer or the vega chunks.
 *
 * Scope rule (remove-katex-settings philosophy): only options that work in
 * both live preview and every export are settable. Chart sizing comes from
 * the spec itself (`width`/`height`/`autosize`), and fine-grained vega
 * knobs stay in the spec's `config` — see
 * .opencode/plans/vega-lite-extension.md §3.
 *
 * The `theme` values mirror Mermaid's `theme` option's two kinds of value:
 * the adaptive voices (`quiet`, `tinted` — derived from the app theme) and
 * self-contained fixed themes (`paper`, `charcoal`, `ocean`, …). `auto` is
 * accepted as a deprecated alias for `quiet`, and `light`/`dark` as aliases
 * for `paper`/`charcoal`.
 */
export const VEGA_LITE_OPTIONS_SCHEMA: FenceOptionSchema = {
  source: SOURCE_OPTION,
  align: {
    type: "string",
    default: "center",
    values: ["left", "center", "right"],
    description: "Chart alignment (same semantics as mermaid's align)",
  },
  scale: {
    type: "number",
    default: 1,
    min: 0.25,
    max: 4,
    description:
      "Display-size multiplier (viewBox-fitted SVG resize; layout cells multiply this automatically)",
  },
  fitToWidth: {
    type: "boolean",
    default: true,
    description:
      "Scale the chart down to fit the viewer width (false = keep the spec's size with horizontal scrollbar)",
  },
  theme: {
    type: "string",
    default: "quiet",
    values: [
      "quiet",
      "tinted",
      ...FIXED_DIAGRAM_THEME_NAMES,
      // Deprecated / alias values, still accepted so older documents keep
      // rendering without a console warning.
      "auto",
      "light",
      "dark",
    ],
    description:
      "Color theme: 'quiet' (default) and 'tinted' derive from the app theme (custom themes included); 'paper', 'charcoal', 'ocean', 'nord', … are self-contained fixed themes",
  },
};

/**
 * The canonical theme value after alias resolution: `quiet`/`tinted` or a
 * universal fixed diagram theme name.
 */
export type VegaLiteTheme = DiagramScheme | FixedDiagramTheme;

export interface VegaLiteRenderOptions {
  align: "left" | "center" | "right";
  /** Display-size multiplier (root SVG width/height resize). */
  scale: number;
  fitToWidth: boolean;
  /** Canonical theme (aliases resolved — see {@link resolveThemeName}). */
  theme: VegaLiteTheme;
  /**
   * Export pipelines only: the "keep the document's diagram themes" toggle
   * (ODT/DOCX dialogs, remembered per format). `true` (the default when
   * absent) renders the adaptive voices in the app theme's light form and
   * fixed themes as pinned; `false` flattens every chart to the neutral
   * light look.
   */
  documentThemes?: boolean;
}

/**
 * Canonicalize a `theme` value: `auto` → `quiet` (deprecated alias),
 * `light` → `paper`, `dark` → `charcoal`. Anything unrecognized degrades to
 * `quiet`.
 */
export function resolveThemeName(value: unknown): VegaLiteTheme {
  if (isDiagramScheme(value)) return value;
  const fixed = resolveFixedDiagramTheme(value, true);
  return fixed ?? "quiet";
}

/**
 * Narrow a merged options record (schema defaults + directive state + fence
 * attributes, via the shared fence-options path) to the typed shape. Values
 * are already coerced/clamped by the merge; the narrowing only pins types
 * and resolves the theme aliases.
 */
export function narrowVegaLiteOptions(
  merged: Record<string, unknown>,
): VegaLiteRenderOptions {
  const align =
    merged.align === "left" || merged.align === "right"
      ? merged.align
      : "center";
  const scaleRaw = Number(merged.scale);
  return {
    align,
    scale: Number.isFinite(scaleRaw) && scaleRaw > 0 ? scaleRaw : 1,
    fitToWidth: merged.fitToWidth !== false,
    theme: resolveThemeName(merged.theme),
    documentThemes: merged.documentThemes !== false,
  };
}

/**
 * Merge schema defaults under the provided values and return a typed options
 * object. The same merge path fence attributes and directives take.
 */
export function resolveVegaLiteOptions(
  opts: Record<string, unknown>,
): VegaLiteRenderOptions {
  return narrowVegaLiteOptions(
    mergeOptions(VEGA_LITE_OPTIONS_SCHEMA, {}, opts),
  );
}
