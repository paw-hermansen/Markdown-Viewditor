/**
 * Page geometry and unit conversions for the DOCX exporter.
 *
 * A4 page with 2 cm margins (EXPORT-PLAN 8.8) — consistent with the PDF
 * exporter's A4 target. All OOXML lengths are twips (1/20 pt, 1440/inch) for
 * text/tables and EMU (914400/inch) for drawings.
 *
 * The frame/baseline math is the shared exporter implementation
 * (`../dimensions.ts`), bound here to the DOCX page content width; the
 * public API is unchanged (call sites keep the width-free names).
 */
import {
  computeMermaidFrameDims as computeMermaidFrameDimsAt,
  computeVegaLiteFrameDims as computeVegaLiteFrameDimsAt,
  fitFrameToPage,
  inlineMathShiftPx,
  viewerToPageScale,
  LINE_CENTER_ABOVE_BASELINE_PX,
  type FrameDims,
} from "../dimensions";

export { inlineMathShiftPx, LINE_CENTER_ABOVE_BASELINE_PX };

export const PAGE_WIDTH_TWIPS = 11906; // A4
export const PAGE_HEIGHT_TWIPS = 16838;
export const MARGIN_TWIPS = 1134; // 2 cm
export const CONTENT_WIDTH_TWIPS = PAGE_WIDTH_TWIPS - 2 * MARGIN_TWIPS; // 9638

/** Content width in CSS px at 96 DPI — the drawing clamp target. */
export const CONTENT_WIDTH_PX = (CONTENT_WIDTH_TWIPS / 1440) * 96; // ≈ 642.5

/**
 * Body text size (11pt — `w:sz` 22 in `styles.ts` docDefaults) as CSS
 * px at 96 DPI: the em base for the table width model
 * (`../table-widths.ts`).
 */
export const BODY_TEXT_SIZE_PX = (11 * 96) / 72; // ≈ 14.67

/**
 * Horizontal cell chrome for the table width model, px: the explicit
 * `w:tblCellMar` left/right margins (108 twips per side — Word's
 * default cell margin, now emitted explicitly so every viewer lays the
 * grid out at the widths `columnTwips` computed).
 */
export const CELL_CHROME_PX = (2 * 108) / 15; // 14.4

/** Scale from viewer layout px to page px (mirrors `odt/dimensions.ts`). */
export const VIEWER_TO_PAGE_SCALE = viewerToPageScale(CONTENT_WIDTH_PX);

export const EMU_PER_PX = 9525; // 914400 EMU/in ÷ 96 px/in

export function pxToEmu(px: number): number {
  return Math.round(px * EMU_PER_PX);
}

export function pxToTwips(px: number): number {
  return Math.round(px * 15); // 1 px = 1/96 in = 15 twips
}

/** CSS px → signed half-points for `w:position` (1 px = 0.75 pt = 1.5 hps). */
export function pxToHalfPoints(px: number): number {
  return Math.max(-2000, Math.min(2000, Math.round(px * 1.5)));
}

/** Clamp a drawing to the content column (the cell width inside layout
 *  cells — plan §7.4), preserving aspect ratio. */
export function fitDrawingToPage(
  logicalWidthPx: number,
  logicalHeightPx: number,
  contentWidthPx: number = CONTENT_WIDTH_PX,
): FrameDims {
  return fitFrameToPage(contentWidthPx, logicalWidthPx, logicalHeightPx);
}

/**
 * Display size for a Mermaid diagram, matching the viewer's layout logic
 * (shared `../dimensions.ts`, retargeted at the DOCX content width).
 */
export function computeMermaidFrameDims(
  naturalWidthPx: number,
  naturalHeightPx: number,
  opts: { maxWidth: number; fitToWidth: boolean },
  contentWidthPx: number = CONTENT_WIDTH_PX,
): FrameDims {
  return computeMermaidFrameDimsAt(
    contentWidthPx,
    naturalWidthPx,
    naturalHeightPx,
    opts,
  );
}

/**
 * Vega-Lite frames: the mermaid model minus `maxWidth` (charts size
 * themselves from the spec; `fitToWidth` caps the viewer column the same
 * way).
 */
export function computeVegaLiteFrameDims(
  naturalWidthPx: number,
  naturalHeightPx: number,
  opts: { fitToWidth: boolean },
  contentWidthPx: number = CONTENT_WIDTH_PX,
): FrameDims {
  return computeVegaLiteFrameDimsAt(
    contentWidthPx,
    naturalWidthPx,
    naturalHeightPx,
    opts,
  );
}
