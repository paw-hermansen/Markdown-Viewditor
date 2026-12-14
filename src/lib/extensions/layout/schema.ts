import type { FenceOptionSchema } from "../types";

/**
 * Attribute schemas and resolved types for the layout block extension
 * (`:::` container + `|||` cell dividers). Lives in its own module so
 * consumers that only need the schemas (e.g. exporters) don't pull in the
 * markdown-it plugin — the same split as `smiles/schema.ts`.
 *
 * Contract: .opencode/plans/layout-extension.md §3 (schemas & 3-tier
 * inheritance) and §4 (grid placement & track width resolution).
 *
 * Inheritance tiers: Container (`<!-- layout: ... -->` → `::: {...}`) →
 * Column (`colN="..."`) → Cell (`||| {...}`). At the Column and Cell tiers
 * an absent key means "inherit from the tier above", so those schemas use
 * sentinel defaults (`""` for strings, absence for `scale`) rather than
 * absolute values — `validateExplicitFenceOptions` preserves absence and
 * the resolver falls back up the chain.
 */

/** Horizontal alignment. */
export type LayoutAlign = "left" | "center" | "right";
/** Vertical alignment. */
export type LayoutValign = "top" | "center" | "bottom";
/** Column/cell overflow (the container's `"wrap"` maps to `"fit"` here). */
export type LayoutOverflow = "fit" | "scroll";
/** Container overflow; `"wrap"` = allow rows to wrap in `cols=auto` flow. */
export type LayoutContainerOverflow = LayoutOverflow | "wrap";
/** Resolved track width spec: a weight (`1..100`) or `auto` (shrink-wrap). */
export type LayoutTrackWidth = number | "auto";

/** Tier 1 — container options (`::: {...}` merged with `<!-- layout: ... -->`). */
export interface LayoutContainerOptions {
  /** `"row"` (default: one row sized by cell spans), `"auto"`, or `"1".."12"`. */
  cols: string;
  /** Gap between columns and rows, in CSS px. */
  gap: number;
  align: LayoutAlign;
  valign: LayoutValign;
  overflow: LayoutContainerOverflow;
  border: boolean;
  /** Default content-scale multiplier for all columns/cells (§6.4, §7.5). */
  scale: number;
  /** Raw `widths="60,40"` sugar string (expanded by the resolver). */
  widths: string;
  /**
   * HTML `id` for the grid's top-level div (`::: {… #my-id}`). Identity, not
   * style: deliberately outside the 3-tier inheritance chain — an inherited
   * id would duplicate across grids — and not declared in
   * `LAYOUT_CONTAINER_SCHEMA`. `""` when the container carries no id.
   */
  id: string;
}

/** Tier 2 — per-column options (`colN="..."`); absent key = inherit. */
export interface LayoutColumnOptions {
  /** `"auto"`, a weight `1..100`, or `"equal"` (unspecified). */
  width?: string;
  align?: LayoutAlign;
  valign?: LayoutValign;
  overflow?: LayoutOverflow;
  border?: boolean;
  scale?: number;
}

/** Tier 3 — per-cell options (`||| {...}`); absent key = inherit. */
export interface LayoutCellOptions {
  /** Grid columns this cell spans (clamped `1..12` at validation). */
  span?: number;
  align?: LayoutAlign;
  valign?: LayoutValign;
  overflow?: LayoutOverflow;
  border?: boolean;
  scale?: number;
}

/** One resolved column track. */
export interface ResolvedLayoutColumn {
  /** 1-based column index. */
  index: number;
  /** Explicit spec from `colN.width` / `widths` (`null` = unspecified). */
  spec: LayoutTrackWidth | null;
  /** Resolved share of the weighted budget (`null` = natural/`auto` track). */
  weight: number | null;
  /** CSS track fragment: `auto` or `minmax(0, 60fr)`. */
  css: string;
}

/** One resolved cell placed in the 2D grid. */
export interface ResolvedLayoutCell {
  /** 0-based cell index in source order. */
  index: number;
  /** 1-based row index. */
  row: number;
  /** 1-based start column. */
  col: number;
  /** 0-based start column (for exporters slicing column widths). */
  colIndex: number;
  /** Effective span (clamped to the remaining columns in the row). */
  span: number;
  align: LayoutAlign;
  valign: LayoutValign;
  overflow: LayoutOverflow;
  /** Resolved border (Container → Column → Cell, nearest wins). */
  border: boolean;
  /** Resolved content scale: Container → Column → Cell, nearest wins. */
  scale: number;
}

/** Fully resolved layout geometry — identical for every surface. */
export interface ResolvedLayoutGrid {
  /** `"auto"` = natural-width flow (`cols=auto`); `"grid"` = weighted tracks. */
  mode: "grid" | "auto";
  /** Number of grid columns per row (`1..12`). */
  colCount: number;
  /** Cells grouped into rows; the last row may be partially filled. */
  rows: ResolvedLayoutCell[][];
  columns: ResolvedLayoutColumn[];
  /** CSS `grid-template-columns` value (e.g. `repeat(2, minmax(0, 1fr))`). */
  gridTemplateColumns: string;
  gap: number;
  align: LayoutAlign;
  valign: LayoutValign;
  overflow: LayoutContainerOverflow;
  /** Container-level `border` (the default for every cell). */
  border: boolean;
  /** Border regime: some cell is bordered (collapsed-grid box model). */
  hasBorders: boolean;
  /** Container-level default scale (cells resolve their own). */
  scale: number;
  /**
   * HTML `id` for the grid's top-level div (`::: {… #my-id}`), `""` when
   * none. Container tier only — see `LayoutContainerOptions.id`.
   */
  id: string;
  /** Non-fatal problems (ignored columns, invalid widths, …). */
  warnings: string[];
}

const ALIGN_VALUES = ["", "left", "center", "right"] as const;
const VALIGN_VALUES = ["", "top", "center", "bottom"] as const;
const OVERFLOW_VALUES = ["", "fit", "scroll"] as const;

/**
 * Tier 1 — container schema. Registered under the `"layout"` namespace for
 * `<!-- layout: ... -->` directives and used to validate `::: {...}` attrs.
 */
export const LAYOUT_CONTAINER_SCHEMA: FenceOptionSchema = {
  cols: {
    type: "string",
    default: "row",
    values: [
      "row",
      "auto",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
    ],
    description:
      'Columns per row: "row" (one row sized by cell spans), "auto" (natural-width flow), or 1..12',
  },
  gap: {
    type: "number",
    default: 16,
    min: 0,
    max: 64,
    description: "Gap between columns and rows, in CSS px",
  },
  align: {
    type: "string",
    default: "left",
    values: ["left", "center", "right"],
    description: "Default horizontal alignment for all columns/cells",
  },
  valign: {
    type: "string",
    default: "top",
    values: ["top", "center", "bottom"],
    description: "Default vertical alignment for all columns/cells",
  },
  overflow: {
    type: "string",
    default: "fit",
    values: ["fit", "scroll", "wrap"],
    description:
      'Container & default cell overflow ("wrap" maps to "fit" at column/cell level)',
  },
  border: {
    type: "boolean",
    default: false,
    description:
      "Array/table grid: borders around every cell with collapsed shared edges (inherited as the default for all columns/cells)",
  },
  scale: {
    type: "number",
    default: 1,
    min: 0.25,
    max: 4,
    description: "Default content-scale multiplier for all columns/cells",
  },
  widths: {
    type: "string",
    default: "",
    description:
      'Sugar for col1..colK widths, e.g. "60,40" (entries: "auto" or weight 1..100); implies cols=K when cols is omitted',
  },
  // col1..col12 hold quoted attribute strings parsed against
  // LAYOUT_COLUMN_SCHEMA (plan §3.1, "Option A" column config).
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [
      `col${i + 1}`,
      {
        type: "string",
        default: "",
        description: `Per-column config for column ${i + 1}, e.g. "width=40 align=right"`,
      },
    ]),
  ),
};

/** Tier 2 — column schema, parsed from `colN="..."` attribute strings. */
export const LAYOUT_COLUMN_SCHEMA: FenceOptionSchema = {
  width: {
    type: "string",
    default: "equal",
    description:
      'Track width: "auto" (shrink-wrap), a weight 1..100, or "equal" (unspecified → equal share)',
  },
  align: {
    type: "string",
    default: "",
    values: ALIGN_VALUES,
    description: 'Horizontal alignment for cells in this column ("" = inherit)',
  },
  valign: {
    type: "string",
    default: "",
    values: VALIGN_VALUES,
    description: 'Vertical alignment for cells in this column ("" = inherit)',
  },
  overflow: {
    type: "string",
    default: "",
    values: OVERFLOW_VALUES,
    description: 'Overflow behavior for cells in this column ("" = inherit)',
  },
  border: {
    type: "boolean",
    default: false,
    description:
      "Borders for the cells of this column — collapsed shared edges merge them into a band (absent = inherit)",
  },
  scale: {
    type: "number",
    default: 1,
    min: 0.25,
    max: 4,
    description: "Content scale for cells in this column (absent = inherit)",
  },
};

/** Tier 3 — cell schema, parsed from `||| {...}` attribute strings. */
export const LAYOUT_CELL_SCHEMA: FenceOptionSchema = {
  span: {
    type: "number",
    default: 1,
    min: 1,
    max: 12,
    description: "Number of grid columns this cell spans",
  },
  align: {
    type: "string",
    default: "",
    values: ALIGN_VALUES,
    description: 'Horizontal alignment override ("" = inherit)',
  },
  valign: {
    type: "string",
    default: "",
    values: VALIGN_VALUES,
    description: 'Vertical alignment override ("" = inherit)',
  },
  overflow: {
    type: "string",
    default: "",
    values: OVERFLOW_VALUES,
    description: 'Overflow override ("" = inherit)',
  },
  border: {
    type: "boolean",
    default: false,
    description:
      "Border around this cell — an emphasis box on its own, or `false` to punch a hole in a container grid (absent = inherit)",
  },
  scale: {
    type: "number",
    default: 1,
    min: 0.25,
    max: 4,
    description: "Content-scale override (absent = inherit)",
  },
};
