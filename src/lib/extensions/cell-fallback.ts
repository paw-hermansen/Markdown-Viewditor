import type { FenceOptionSchema } from "./types";
import { RESET } from "./fence-options";

/**
 * Cell-level option fallbacks from the enclosing layout cell
 * (plan §6.3/§6.4), shared by the viewer (fence-plugin.ts) and the
 * Typst/ODT/DOCX exporters so `align`, `scale`, and `overflow` resolve
 * identically on every surface:
 *
 *  - `align`: the cell's alignment is the fallback *below* fence attrs and
 *    directive state — a fence that set `align` (either layer) keeps it.
 *    The tier governs the cell's CONTENT: `$$` display math carries the
 *    same fallbacks (layout stamps math_block tokens too).
 *  - `scale`: the cell's content scale multiplies the fence's display size
 *    (cell scale × fence scale) through the extension's size option — `scale`,
 *    or `maxWidth` for Mermaid-style hosts — clamped to that option's schema
 *    range (mirroring what the schema merge would do). Math is NOT folded
 *    here: the cell's scale is a font-size multiplier on the cell
 *    (layout/styles.ts) and KaTeX is em-based, so it inherits the scale on
 *    screen while the raster and MathML paths multiply at their emit. Folding
 *    `fontsize` in as well would double-scale.
 *  - `overflow` → `fitToWidth`: the cell's overflow mode is the fallback
 *    for the fences' `fitToWidth` (plan §6.3): `scroll` keeps wide content
 *    at size (the diagram's own scroll wrapper scrolls), `fit` shrinks it
 *    to fit. An explicit `fitToWidth` (fence attrs or directive) wins.
 */

/** Cell fallback values (`ResolvedLayoutCell.align` / `.scale` / `.overflow`). */
export interface CellFallback {
  /** `""` = the raw layer degraded (e.g. `align=up`) to "no fallback". */
  align?: "left" | "center" | "right" | "" | null;
  scale?: number | null;
  overflow?: "fit" | "scroll" | "" | null;
}

export function isExplicit(
  layer: Record<string, unknown>,
  key: string,
): boolean {
  const value = layer[key];
  return value !== undefined && value !== RESET;
}

/**
 * The cell alignment that would become the fallback for these pre-merge
 * layers, or `null` when the fallback must not apply. `alignAliasKeys`
 * names options that set alignment under another name (KaTeX's `fleqn` is
 * an alias of `align=left`): an explicit alias counts as "the user chose an
 * alignment" and suppresses the fallback — the same precedence the
 * exporters' `buildMathRenderOpts` implements.
 */
export function cellAlignFallback(
  schema: FenceOptionSchema,
  fenceOpts: Record<string, unknown>,
  directiveState: Record<string, unknown>,
  fallback: CellFallback,
  alignAliasKeys: readonly string[] = [],
): string | null {
  const cellAlign = fallback.align;
  if (typeof cellAlign !== "string" || cellAlign === "" || !schema.align) {
    return null;
  }
  const keys = ["align", ...alignAliasKeys];
  const explicit = keys.some(
    (key) => isExplicit(fenceOpts, key) || isExplicit(directiveState, key),
  );
  return explicit ? null : cellAlign;
}

/**
 * Apply the cell fallbacks to one fence's merged options. `fenceOpts` and
 * `directiveState` must be the *pre-merge* layers (explicit keys only /
 * cumulative directive state) so "did the user set align?" stays
 * answerable after `mergeOptions` filled schema defaults.
 */
export function applyCellFallbacks(
  schema: FenceOptionSchema,
  mergedOpts: Record<string, unknown>,
  fenceOpts: Record<string, unknown>,
  directiveState: Record<string, unknown>,
  fallback: CellFallback,
  alignAliasKeys: readonly string[] = [],
): Record<string, unknown> {
  let result = mergedOpts;

  const cellAlign = cellAlignFallback(
    schema,
    fenceOpts,
    directiveState,
    fallback,
    alignAliasKeys,
  );
  if (cellAlign !== null) {
    result = { ...result, align: cellAlign };
  }

  // Overflow → fitToWidth (plan §6.3): scroll keeps content at size, fit
  // shrinks it to the cell.
  if (
    schema.fitToWidth?.type === "boolean" &&
    typeof fallback.overflow === "string" &&
    fallback.overflow !== "" &&
    !isExplicit(fenceOpts, "fitToWidth") &&
    !isExplicit(directiveState, "fitToWidth")
  ) {
    result = { ...result, fitToWidth: fallback.overflow !== "scroll" };
  }

  const cellScale = Number(fallback.scale);
  if (Number.isFinite(cellScale) && cellScale > 0 && cellScale !== 1) {
    result = scaleDisplayOption(schema, result, cellScale);
  }
  return result;
}

/**
 * Multiply the extension's display-size option (`scale`, else `maxWidth`)
 * by `cellScale`, clamped to the option's schema range.
 */
export function scaleDisplayOption(
  schema: FenceOptionSchema,
  mergedOpts: Record<string, unknown>,
  cellScale: number,
): Record<string, unknown> {
  const key =
    schema.scale?.type === "number"
      ? "scale"
      : schema.maxWidth?.type === "number"
        ? "maxWidth"
        : null;
  if (!key) return mergedOpts;
  const def = schema[key];
  const base = Number(mergedOpts[key]);
  let scaled = (Number.isFinite(base) ? base : Number(def.default)) * cellScale;
  if (typeof def.min === "number") scaled = Math.max(def.min, scaled);
  if (typeof def.max === "number") scaled = Math.min(def.max, scaled);
  return { ...mergedOpts, [key]: scaled };
}
