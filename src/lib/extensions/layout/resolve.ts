import { mergeOptions } from "../directive-merge";
import {
  RESET,
  extractBraceAttrs,
  parseAttrString,
  validateExplicitFenceOptions,
} from "../fence-options";
import type { FenceOptionSchema } from "../types";
import {
  LAYOUT_CELL_SCHEMA,
  LAYOUT_COLUMN_SCHEMA,
  LAYOUT_CONTAINER_SCHEMA,
  type LayoutAlign,
  type LayoutCellOptions,
  type LayoutColumnOptions,
  type LayoutContainerOptions,
  type LayoutOverflow,
  type LayoutTrackWidth,
  type LayoutValign,
  type ResolvedLayoutCell,
  type ResolvedLayoutColumn,
  type ResolvedLayoutGrid,
} from "./schema";

/**
 * Pure, deterministic layout resolver (plan §4). The HTML renderer and the
 * Typst/ODT/DOCX exporters all consume the same `ResolvedLayoutGrid`, so
 * grid geometry can never drift between surfaces.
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

/** Sentinel-free explicit layer: `validateExplicitFenceOptions` output. */
type ExplicitLayer = Record<string, unknown>;

/**
 * Normalize a raw `{...}` attribute payload (braces optional) to the bare
 * `key=value` string that `parseAttrString` expects.
 */
function normalizeRawAttrs(raw: string | null | undefined): string {
  if (!raw) return "";
  const inner = extractBraceAttrs(raw);
  return inner !== null ? inner : raw.trim();
}

/** `!key` resets: overlay wins; `RESET` clears the key back to inherit/default. */
function mergeExplicitLayers(
  base: ExplicitLayer,
  overlay: ExplicitLayer,
): ExplicitLayer {
  const out: ExplicitLayer = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    if (value === RESET) {
      delete out[key];
    } else {
      out[key] = value;
    }
  }
  return out;
}

function parseLayer(
  raw: string | null | undefined,
  schema: FenceOptionSchema,
): ExplicitLayer {
  return validateExplicitFenceOptions(
    parseAttrString(normalizeRawAttrs(raw)),
    schema,
  );
}

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== RESET && String(value).trim() !== "";
}

function toContainerOptions(
  merged: Record<string, unknown>,
  id: string,
): LayoutContainerOptions {
  return {
    cols: String(merged.cols),
    gap: Number(merged.gap),
    align: merged.align as LayoutAlign,
    valign: merged.valign as LayoutValign,
    overflow: merged.overflow as LayoutContainerOptions["overflow"],
    border: Boolean(merged.border),
    scale: Number(merged.scale),
    widths: String(merged.widths ?? ""),
    id,
  };
}

/**
 * Extract the container's HTML `id` from its raw `{...}` payload: the
 * `#name` sugar (same id charset as heading `{#custom-id}`) or `id=name`.
 * Container tier only — `#id` on the `<!-- layout: ... -->` directive or a
 * `||| {...}` cell is ignored, because an inherited id would duplicate
 * across grids. Invalid ids warn and drop; `!id` is a no-op.
 */
function extractContainerId(
  raw: string | null | undefined,
  warnings: string[],
): string {
  const value = parseAttrString(normalizeRawAttrs(raw)).id;
  if (value === undefined || value === false) return "";
  if (typeof value === "boolean") {
    warnings.push('invalid id (use "#my-id" or "id=my-id")');
    return "";
  }
  const id = String(value);
  if (!/^[\w-]+$/.test(id)) {
    warnings.push(`invalid id "${id}" (use letters, digits, "_" and "-")`);
    return "";
  }
  return id;
}

/**
 * Column-tier options are inherit-sentinels: only explicitly provided keys
 * are kept (absent = inherit from the container).
 */
function toColumnOptions(layer: ExplicitLayer): LayoutColumnOptions {
  const out: LayoutColumnOptions = {};
  if (typeof layer.width === "string") out.width = layer.width;
  if (layer.align !== undefined && layer.align !== RESET)
    out.align = layer.align as LayoutAlign;
  if (layer.valign !== undefined && layer.valign !== RESET) {
    out.valign = layer.valign as LayoutValign;
  }
  if (layer.overflow !== undefined && layer.overflow !== RESET) {
    out.overflow = layer.overflow as LayoutOverflow;
  }
  if (typeof layer.border === "boolean") out.border = layer.border;
  if (typeof layer.scale === "number") out.scale = layer.scale;
  return out;
}

function toCellOptions(layer: ExplicitLayer): LayoutCellOptions {
  const out: LayoutCellOptions = {};
  if (typeof layer.span === "number") out.span = layer.span;
  if (layer.align !== undefined && layer.align !== RESET)
    out.align = layer.align as LayoutAlign;
  if (layer.valign !== undefined && layer.valign !== RESET) {
    out.valign = layer.valign as LayoutValign;
  }
  if (layer.overflow !== undefined && layer.overflow !== RESET) {
    out.overflow = layer.overflow as LayoutOverflow;
  }
  if (typeof layer.border === "boolean") out.border = layer.border;
  if (typeof layer.scale === "number") out.scale = layer.scale;
  return out;
}

/**
 * Parse a `width` spec: `"auto"` | a finite weight clamped to `1..100`.
 * `"equal"` / empty / `RESET` mean "unspecified" (`null`). Anything else
 * warns and degrades to unspecified.
 */
function parseWidthSpec(
  value: unknown,
  warnings: string[],
  label: string,
): LayoutTrackWidth | null {
  if (value === undefined || value === RESET) return null;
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
function parseWidthsList(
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

function clampInt(value: number, min: number, max: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/** Round to 4 decimals (CSS `fr` ratios beyond that are noise). */
function formatFr(weight: number): string {
  return String(Math.round(weight * 1e4) / 1e4);
}

const FR_EPSILON = 1e-4;

/**
 * Per-cell effective scale: the resolved cell scale times a fence's own
 * scale (e.g. SMILES `scale=`). Display-size multipliers multiply — the
 * nearest tier wins for *inheriting* the cell scale (plan §3.3).
 */
export function effectiveScale(cellScale: number, fenceScale = 1): number {
  return cellScale * fenceScale;
}

/**
 * Key-by-key merge of `col1..col12` attribute strings from the directive
 * layer and the `:::` layer (plan §3.2): directive values form the base,
 * container values override per key, `!key` inside a `colN` string reverts
 * that key to inherit/default, and `!colN` on the container clears the
 * whole column config (including the directive's).
 *
 * Returns one entry per column index `1..colCount`.
 */
export function parseColumnSpecs(
  directiveOpts: Record<string, unknown>,
  containerOpts: Record<string, unknown>,
  colCount: number,
): LayoutColumnOptions[] {
  const result: LayoutColumnOptions[] = [];
  for (let n = 1; n <= Math.max(0, colCount); n++) {
    const key = `col${n}`;
    const dirRaw = directiveOpts[key];
    const conRaw = containerOpts[key];
    if (conRaw === RESET) {
      // `::: { !colN }` resets the column config entirely.
      result.push({});
      continue;
    }
    const dirLayer =
      typeof dirRaw === "string"
        ? parseLayer(dirRaw, LAYOUT_COLUMN_SCHEMA)
        : {};
    const conLayer =
      typeof conRaw === "string"
        ? parseLayer(conRaw, LAYOUT_COLUMN_SCHEMA)
        : {};
    result.push(toColumnOptions(mergeExplicitLayers(dirLayer, conLayer)));
  }
  return result;
}

/**
 * Resolve container + column + cell attributes into the shared grid
 * geometry (plan §4.1 placement + §4.2 track widths).
 *
 * @param directiveOpts cumulative `<!-- layout: ... -->` state
 *   (`getDirectiveState` output; may contain `RESET` symbols).
 * @param containerRawAttrs raw `::: {...}` attribute payload (braces optional).
 * @param cellRawAttrsList raw `||| {...}` payloads, one per cell in source
 *   order (`null` when a divider carried no attributes).
 */
export function resolveLayoutGrid(
  directiveOpts: Record<string, unknown> = {},
  containerRawAttrs: string | null = null,
  cellRawAttrsList: Array<string | null> = [],
): ResolvedLayoutGrid {
  const warnings: string[] = [];

  // --- Tier 1: container (directive → :::, RESET-aware). ---
  const containerLayer = parseLayer(containerRawAttrs, LAYOUT_CONTAINER_SCHEMA);
  const container = toContainerOptions(
    mergeOptions(LAYOUT_CONTAINER_SCHEMA, directiveOpts, containerLayer),
    extractContainerId(containerRawAttrs, warnings),
  );

  // A `cols` value that survived RESET handling counts as explicit; the
  // `widths` sugar only implies `cols=K` when `cols` is omitted.
  let colsRaw: unknown = directiveOpts.cols;
  if (containerLayer.cols !== undefined) colsRaw = containerLayer.cols;
  const colsGiven = colsRaw !== undefined && colsRaw !== RESET;

  // --- Tier 3: cell attribute payloads. ---
  const cellOpts = cellRawAttrsList.map((raw) =>
    toCellOptions(parseLayer(raw, LAYOUT_CELL_SCHEMA)),
  );

  // --- `widths` sugar. ---
  const widthsEntries = parseWidthsList(container.widths, warnings);

  // --- Column count & mode (plan §4.1 step 1). ---
  const totalSpan = clampInt(
    cellOpts.reduce((sum, cell) => sum + (cell.span ?? 1), 0),
    1,
    12,
  );
  let mode: "grid" | "auto";
  let colCount: number;
  if (container.cols === "auto") {
    mode = "auto";
    colCount = totalSpan;
  } else if (container.cols === "row") {
    mode = "grid";
    colCount =
      !colsGiven && widthsEntries.length > 0
        ? clampInt(widthsEntries.length, 1, 12)
        : totalSpan;
  } else {
    mode = "grid";
    colCount = clampInt(parseInt(container.cols, 10), 1, 12);
  }

  if (
    widthsEntries.length > 0 &&
    colsGiven &&
    widthsEntries.length !== colCount
  ) {
    warnings.push(
      `widths has ${widthsEntries.length} entries but cols=${container.cols} (cols wins; ` +
        (widthsEntries.length > colCount
          ? "extra entries ignored)"
          : "missing entries are unspecified)"),
    );
  }

  // --- Tier 2: column configs (key-by-key directive ↔ ::: merge). ---
  const columnConfigs = parseColumnSpecs(
    directiveOpts,
    containerLayer,
    colCount,
  );
  for (let n = colCount + 1; n <= 12; n++) {
    if (
      isPresent(directiveOpts[`col${n}`]) ||
      isPresent(containerLayer[`col${n}`])
    ) {
      warnings.push(`col${n} ignored: the layout has ${colCount} column(s)`);
    }
  }

  // --- Track width specs: explicit colN.width beats the widths sugar. ---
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

  // --- Weighted budget distribution (plan §4.2). ---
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

  // --- Cell placement (plan §4.1 step 2). ---
  const containerCellOverflow: LayoutOverflow =
    container.overflow === "wrap" ? "fit" : container.overflow;
  const rows: ResolvedLayoutCell[][] = [];
  let row: ResolvedLayoutCell[] = [];
  let colIdx = 0;
  cellOpts.forEach((cell, index) => {
    const desiredSpan = clampInt(cell.span ?? 1, 1, colCount);
    if (colIdx + desiredSpan > colCount) {
      if (row.length > 0) rows.push(row);
      row = [];
      colIdx = 0;
    }
    const startCol = colIdx;
    const span = Math.min(desiredSpan, colCount - startCol);
    const column = columnConfigs[startCol];
    row.push({
      index,
      row: rows.length + 1,
      col: startCol + 1,
      colIndex: startCol,
      span,
      align: cell.align ?? column.align ?? container.align,
      valign: cell.valign ?? column.valign ?? container.valign,
      overflow: cell.overflow ?? column.overflow ?? containerCellOverflow,
      border: cell.border ?? column.border ?? container.border,
      scale: cell.scale ?? column.scale ?? container.scale,
    });
    colIdx += span;
    if (colIdx === colCount) {
      rows.push(row);
      row = [];
      colIdx = 0;
    }
  });
  if (row.length > 0) rows.push(row);

  return {
    mode,
    colCount,
    rows,
    columns,
    gridTemplateColumns,
    gap: container.gap,
    align: container.align,
    valign: container.valign,
    overflow: container.overflow,
    border: container.border,
    hasBorders: rows.some((row) => row.some((cell) => cell.border)),
    scale: container.scale,
    id: container.id,
    warnings,
  };
}
