import type {
  LayoutColumnOptions,
  LayoutTrackWidth,
  ResolvedLayoutColumn,
} from "./schema";

/**
 * Track width resolution for the layout grid (plan §3.1/§3.2/§4.2): the
 * `width`/`widths` spec parsing, the weighted budget distribution, and the
 * CSS track generation. Pure functions of the column configs — the HTML
 * renderer and the Typst/ODT/DOCX exporters all read the resulting
 * `ResolvedLayoutColumn`s.
 *
 * Column width semantics (plan §3.1/§3.2/§4.2):
 *   - `widths="60,40"` is container sugar that fills the `width` of any
 *     column without an explicit `colN="width=..."` (at either layer), and
 *     implies `cols=K` when `cols` is omitted. Explicit `cols` always wins
 *     over the sugar's implied count.
 *   - `cols=auto` keeps every unspecified track natural (`auto`); pinned
 *     numeric widths keep fr weights (the plan's "unless any colN specifies
 *     a numeric width" ambiguity is resolved as: pinned fr tracks among
 *     natural tracks).
 *   - Grid mode distributes the weighted budget exactly as plan §4.2:
 *     unspecified tracks share `(100 − S) / U`; when `S ≥ 100` they fall
 *     back to `100 / colCount` and the numeric weights renormalize to 100.
 */

/**
 * Parse a `width` spec: `"auto"` | a finite weight clamped to `1..100`.
 * `"equal"` / empty / `RESET` mean "unspecified" (`null`). Anything else
 * warns and degrades to unspecified.
 *
 * This is the only width validation: `LAYOUT_COLUMN_SCHEMA.width` is a
 * free-form string (`auto` | `equal` | weight) and the `widths` sugar
 * bypasses the schemas entirely, so the 1..100 clamp and the warnings live
 * here rather than in the schema's `coerceValue`.
 */
export function parseWidthSpec(
  value: unknown,
  warnings: string[],
  label: string,
): LayoutTrackWidth | null {
  if (value === undefined || value === null) return null;
  const str = String(value).trim();
  if (str === "" || str === "equal") return null;
  if (str === "auto") return "auto";
  const num = typeof value === "number" ? value : Number(str);
  if (!Number.isFinite(num)) {
    warnings.push(
      `${label}: invalid width "${str}" (use "auto" or a weight 1..100)`,
    );
    return null;
  }
  return Math.min(100, Math.max(1, num));
}

/** Parse the `widths="60,40"` sugar into per-entry specs. */
export function parseWidthsList(
  widths: string,
  warnings: string[],
): Array<LayoutTrackWidth | null> {
  const entries = widths
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  return entries.map((entry, i) =>
    parseWidthSpec(entry, warnings, `widths[${i + 1}]`),
  );
}

/**
 * One width spec per column `1..colCount`: an explicit `colN.width` (from
 * either layer) beats the matching `widths` sugar entry; missing entries
 * are unspecified.
 */
export function resolveTrackSpecs(
  columnConfigs: LayoutColumnOptions[],
  widthsEntries: Array<LayoutTrackWidth | null>,
  colCount: number,
  warnings: string[],
): Array<LayoutTrackWidth | null> {
  const specs: Array<LayoutTrackWidth | null> = [];
  for (let c = 1; c <= colCount; c++) {
    const explicitSpec = parseWidthSpec(
      columnConfigs[c - 1].width,
      warnings,
      `col${c}.width`,
    );
    specs.push(
      explicitSpec ??
        (c - 1 < widthsEntries.length ? widthsEntries[c - 1] : null),
    );
  }
  return specs;
}

/** Round to 4 decimals (CSS `fr` ratios beyond that are noise). */
function formatFr(weight: number): string {
  return String(Math.round(weight * 1e4) / 1e4);
}

const FR_EPSILON = 1e-4;

/**
 * Weighted budget distribution (plan §4.2) and CSS track generation from
 * the resolved specs. Returns the per-column descriptors and the
 * `grid-template-columns` value.
 */
export function buildTracks(
  specs: Array<LayoutTrackWidth | null>,
  mode: "grid" | "auto",
  colCount: number,
): {
  columns: ResolvedLayoutColumn[];
  gridTemplateColumns: string;
} {
  const weights: Array<number | null> = specs.map((spec) =>
    typeof spec === "number" ? spec : null,
  );
  const numericIndices = specs
    .map((spec, i) => (typeof spec === "number" ? i : -1))
    .filter((i) => i >= 0);
  const unspecifiedIndices = specs
    .map((spec, i) => (spec === null ? i : -1))
    .filter((i) => i >= 0);
  const S = numericIndices.reduce((sum, i) => sum + (weights[i] as number), 0);
  const U = unspecifiedIndices.length;

  if (mode === "grid") {
    if (U > 0 && S < 100) {
      const share = (100 - S) / U;
      for (const i of unspecifiedIndices) weights[i] = share;
    } else if (U > 0 && S >= 100) {
      // Fallback share for unspecified tracks; numeric weights renormalize
      // proportionally so they sum to 100.
      for (const i of unspecifiedIndices) weights[i] = 100 / colCount;
      for (const i of numericIndices) {
        weights[i] = ((weights[i] as number) * 100) / S;
      }
    }
    // U === 0: numeric weights used directly ("auto" tracks stay natural).
  }
  // mode === "auto": unspecified tracks stay natural (weight null); pinned
  // numeric tracks keep their fr weight.

  // --- CSS track generation. ---
  const numericWeights = weights.filter((w): w is number => w !== null);
  const allNumericEqual =
    numericWeights.length > 0 &&
    numericWeights.every((w) => Math.abs(w - numericWeights[0]) < FR_EPSILON);
  const cssPerColumn = weights.map((weight) =>
    weight === null
      ? "auto"
      : `minmax(0, ${formatFr(allNumericEqual ? 1 : weight)}fr)`,
  );
  const hasAuto = weights.some((w) => w === null);
  let gridTemplateColumns: string;
  if (numericWeights.length === 0) {
    gridTemplateColumns = `repeat(${colCount}, auto)`;
  } else if (!hasAuto && allNumericEqual) {
    gridTemplateColumns = `repeat(${colCount}, minmax(0, 1fr))`;
  } else {
    gridTemplateColumns = cssPerColumn.join(" ");
  }

  const columns: ResolvedLayoutColumn[] = specs.map((spec, i) => ({
    index: i + 1,
    spec,
    weight: weights[i],
    css: cssPerColumn[i],
  }));
  return { columns, gridTemplateColumns };
}
