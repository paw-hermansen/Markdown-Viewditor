/**
 * Typst page geometry — the typeset PDF targets A4 with 10mm margins
 * (the generator emits the `#set page(paper: "a4", margin: 10mm)` preamble
 * with the theme commit), so the printable content width is fixed at
 * 190mm. Frame math is the shared exporter implementation
 * (`../dimensions.ts`) parameterized with this width. The Typst document
 * is laid out at 96dpi px like the viewer; the PDF path converts to points.
 */

/** A4 sheet minus 2×10mm margins, in CSS px at 96dpi (≈ 718.1). */
export const TYPST_PAGE_CONTENT_WIDTH_PX = ((210 - 2 * 10) / 25.4) * 96;

/** CSS px (96dpi) → PDF points (72dpi). */
export function pxToPt(px: number): number {
  return px * 0.75;
}

/** PDF points (72dpi) → CSS px (96dpi). */
export function ptToPx(pt: number): number {
  return pt / 0.75;
}

/**
 * Horizontal cell chrome of a Typst table cell, px: the `table` default
 * inset is `0% + 5pt` per side (no gutter). The table width model
 * (`../table-widths.ts`) adds this to both column measures.
 */
export const TYPST_TABLE_CELL_CHROME_PX = ptToPx(2 * 5);
