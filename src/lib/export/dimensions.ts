/**
 * Shared page-geometry math for the exporters.
 *
 * Every exporter scales the viewer's layout onto its own page content width
 * (ODT: `odt/dimensions.ts`, DOCX: `docx/dimensions.ts`, typeset PDF:
 * `typst/`), and all of them frame drawings with the same algorithm. This
 * module is the single implementation, parameterized by the page content
 * width so frame sizing can never drift between exporters (it used to be
 * duplicated per exporter, with comments pointing at each other).
 */
import { VIEWER_CONTENT_MAX_WIDTH_PX } from "$lib/constants/layout";

export interface FrameDims {
  frameWidthPx: number;
  frameHeightPx: number;
}

/**
 * Height above the text baseline of a body-text line box's center.
 *
 * Calibri 11pt with the DOCX `docDefaults` rule `w:line=276 w:lineRule="auto"`
 * (1.15 spacing): single line ≈ 17.5px, ×1.15 ≈ 20px, whose center sits
 * ≈ 5px above the baseline. The inline-math shift aims the formula's ink at
 * this height — the placement the ODT exporter's `Formula` graphic style
 * (`vertical-pos="middle" vertical-rel="text"`) produces. One tunable
 * constant; verified against ODT output in TEST-PLAN 7.10.
 */
export const LINE_CENTER_ABOVE_BASELINE_PX = 5;

/**
 * Vertical shift (CSS px, positive = down) that moves an inline drawing
 * from a bottom-edge-on-the-baseline placement to line-centered: the frame
 * center sits `H/2` above the baseline and must land at
 * {@link LINE_CENTER_ABOVE_BASELINE_PX}.
 */
export function inlineMathShiftPx(frameHeightPx: number): number {
  return frameHeightPx / 2 - LINE_CENTER_ABOVE_BASELINE_PX;
}

/** Scale from viewer layout px to page px for a given page content width. */
export function viewerToPageScale(pageContentWidthPx: number): number {
  return pageContentWidthPx / VIEWER_CONTENT_MAX_WIDTH_PX;
}

/**
 * Clamp a drawing to the page content width, preserving aspect ratio.
 * (`fitDrawingToPage` in the DOCX exporter — same function, bound width.)
 */
export function fitFrameToPage(
  pageContentWidthPx: number,
  logicalWidthPx: number,
  logicalHeightPx: number,
): FrameDims {
  if (logicalWidthPx <= pageContentWidthPx) {
    return { frameWidthPx: logicalWidthPx, frameHeightPx: logicalHeightPx };
  }
  const fitScale = pageContentWidthPx / logicalWidthPx;
  return {
    frameWidthPx: logicalWidthPx * fitScale,
    frameHeightPx: logicalHeightPx * fitScale,
  };
}

export interface DiagramFrameInput {
  /** The exporter's page content width — the viewer→page scale base. */
  pageContentWidthPx: number;
  /**
   * Width the drawing may occupy (the cell content width inside a layout
   * grid). Defaults to the page content width.
   */
  availableWidthPx?: number;
  naturalWidthPx: number;
  naturalHeightPx: number;
  /** Mermaid's logical viewer-column cap; omitted/Infinity for Vega-Lite. */
  maxWidth?: number;
  fitToWidth: boolean;
}

/**
 * Display size for a Mermaid/Vega-Lite diagram, matching the viewer's layout
 * logic while keeping the two page-space bounds separate:
 *
 * 1. Resolve the viewer display width (`fitToWidth`/`maxWidth`).
 * 2. Apply the global viewer→page scale exactly once.
 * 3. Clamp to the available page/cell content width.
 *
 * Passing a cell width as `pageContentWidthPx` would multiply the diagram by
 * `cellWidth / viewerWidth`; that is not a clamp. Layout cells pass their
 * width as `availableWidthPx` only.
 */
export function computeDiagramFrameDims(input: DiagramFrameInput): FrameDims {
  const {
    pageContentWidthPx,
    availableWidthPx = pageContentWidthPx,
    naturalWidthPx,
    naturalHeightPx,
    maxWidth = Number.POSITIVE_INFINITY,
    fitToWidth,
  } = input;
  if (naturalWidthPx <= 0 || naturalHeightPx <= 0) {
    return { frameWidthPx: naturalWidthPx, frameHeightPx: naturalHeightPx };
  }
  const displayWidthPx =
    fitToWidth === false
      ? naturalWidthPx
      : Math.min(naturalWidthPx, maxWidth, VIEWER_CONTENT_MAX_WIDTH_PX);
  const pageScale = viewerToPageScale(pageContentWidthPx);
  const aspect = naturalHeightPx / naturalWidthPx;
  return fitFrameToPage(
    availableWidthPx,
    displayWidthPx * pageScale,
    displayWidthPx * aspect * pageScale,
  );
}

/**
 * Mermaid display size: the shared diagram frame model with `maxWidth` and
 * `fitToWidth` fence options.
 */
export function computeMermaidFrameDims(input: DiagramFrameInput): FrameDims {
  return computeDiagramFrameDims(input);
}

/**
 * Vega-Lite frames: the Mermaid model minus `maxWidth` (charts size
 * themselves from the spec; `fitToWidth` caps the viewer column the same
 * way).
 */
export function computeVegaLiteFrameDims(
  input: Omit<DiagramFrameInput, "maxWidth">,
): FrameDims {
  return computeDiagramFrameDims({
    ...input,
    maxWidth: Number.POSITIVE_INFINITY,
  });
}
