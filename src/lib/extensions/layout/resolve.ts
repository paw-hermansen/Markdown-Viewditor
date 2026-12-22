import { mergeOptions } from "../directive-merge";
import { RESET } from "../fence-options";
import {
  explicitLayer,
  extractContainerId,
  isConfigured,
  parseLayer,
  toContainerOptions,
  type ExplicitLayer,
} from "./layers";
import { buildTracks, parseWidthsList, resolveTrackSpecs } from "./tracks";
import {
  LAYOUT_CELL_SCHEMA,
  LAYOUT_COLUMN_SCHEMA,
  LAYOUT_CONTAINER_SCHEMA,
  MAX_LAYOUT_COLUMNS,
  type LayoutCellOptions,
  type LayoutColumnOptions,
  type LayoutContainerOptions,
  type LayoutOverflow,
  type ResolvedLayoutCell,
  type ResolvedLayoutGrid,
} from "./schema";

/**
 * Pure, deterministic layout resolver (plan §4). The HTML renderer and the
 * Typst/ODT/DOCX exporters all consume the same `ResolvedLayoutGrid`, so
 * grid geometry can never drift between surfaces.
 *
 * The pipeline splits along its seams:
 *   - attribute-layer merge → `layers.ts` (`explicitLayer`, the one
 *     inherit-aware merge; Tier 1's defaults-filled merge lives here),
 *   - width specs + track budget → `tracks.ts`,
 *   - cell placement → `placeCells` below.
 *
 * Column width semantics (plan §3.1/§3.2/§4.2) are documented in
 * `tracks.ts`.
 */

/**
 * Key-by-key merge of `col1..col12` attribute strings from the directive
 * layer and the `:::` layer (plan §3.2): directive values form the base,
 * container values override per key, `!key` inside a `colN` string reverts
 * that key to inherit, and `!colN` on the container clears the whole
 * column config (including the directive's). `explicitLayer` (layers.ts)
 * owns the merge semantics.
 *
 * Returns one entry per column index `1..colCount`.
 */
function parseColumnSpecs(
  directiveOpts: Record<string, unknown>,
  containerLayer: ExplicitLayer,
  colCount: number,
): LayoutColumnOptions[] {
  const result: LayoutColumnOptions[] = [];
  for (let n = 1; n <= Math.max(0, colCount); n++) {
    const key = `col${n}`;
    const dirRaw = directiveOpts[key];
    const conRaw = containerLayer[key];
    if (conRaw === RESET) {
      // `::: { !colN }` resets the column config entirely.
      result.push({});
      continue;
    }
    result.push(
      explicitLayer<LayoutColumnOptions>(
        LAYOUT_COLUMN_SCHEMA,
        typeof dirRaw === "string" ? dirRaw : null,
        typeof conRaw === "string" ? conRaw : null,
      ),
    );
  }
  return result;
}

/**
 * Cell placement (plan §4.1 step 2): row-major into `colCount` tracks,
 * wrapping when the desired span does not fit the remainder, with each
 * cell's options resolved Container → Column → Cell (nearest wins).
 */
function placeCells(
  cellOpts: LayoutCellOptions[],
  columnConfigs: LayoutColumnOptions[],
  container: LayoutContainerOptions,
  colCount: number,
): ResolvedLayoutCell[][] {
  // Container `"wrap"` is cell-level `"fit"` (rows wrap, cells don't).
  const containerCellOverflow: LayoutOverflow =
    container.overflow === "wrap" ? "fit" : container.overflow;
  const rows: ResolvedLayoutCell[][] = [];
  let row: ResolvedLayoutCell[] = [];
  let colIdx = 0;
  cellOpts.forEach((cell, index) => {
    // Spans are schema-clamped to 1..MAX but not rounded (`span=2.7` is
    // valid input): round once here, then clamp to the row's remainder.
    const desiredSpan = Math.min(Math.round(cell.span ?? 1), colCount);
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
  return rows;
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

  // --- Tier 1: container (directive → :::, RESET-aware). Its schema has
  // no `inherit` markers — the defaults are the chain's fallback base — so
  // the shared `mergeOptions` contract is correct here and only here. ---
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

  // --- Tier 3: cell attribute payloads (explicit keys only; absent =
  // inherit). ---
  const cellOpts = cellRawAttrsList.map((raw) =>
    explicitLayer<LayoutCellOptions>(LAYOUT_CELL_SCHEMA, raw),
  );

  // --- `widths` sugar. ---
  const widthsEntries = parseWidthsList(container.widths, warnings);

  // --- Column count & mode (plan §4.1 step 1). Cell spans sum unrounded
  // and the total rounds once, clamped to the schema's ceiling
  // (`MAX_LAYOUT_COLUMNS`). ---
  const totalSpan = Math.min(
    MAX_LAYOUT_COLUMNS,
    Math.max(
      1,
      Math.round(cellOpts.reduce((sum, cell) => sum + (cell.span ?? 1), 0)),
    ),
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
        ? Math.min(MAX_LAYOUT_COLUMNS, widthsEntries.length)
        : totalSpan;
  } else {
    mode = "grid";
    // Schema-validated: `cols` is one of "1".."12" here (anything else
    // coerced to the default "row" above), so no re-clamp.
    colCount = parseInt(container.cols, 10);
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
  for (let n = colCount + 1; n <= MAX_LAYOUT_COLUMNS; n++) {
    if (
      isConfigured(directiveOpts, `col${n}`) ||
      isConfigured(containerLayer, `col${n}`)
    ) {
      warnings.push(`col${n} ignored: the layout has ${colCount} column(s)`);
    }
  }

  // --- Track widths: explicit colN.width beats the widths sugar. ---
  const specs = resolveTrackSpecs(
    columnConfigs,
    widthsEntries,
    colCount,
    warnings,
  );

  // --- Weighted budget distribution + CSS tracks (plan §4.2). ---
  const { columns, gridTemplateColumns } = buildTracks(specs, mode, colCount);

  // --- Cell placement (plan §4.1 step 2). ---
  const rows = placeCells(cellOpts, columnConfigs, container, colCount);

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
