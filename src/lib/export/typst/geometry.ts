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
