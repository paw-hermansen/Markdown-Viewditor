/**
 * ODT page geometry — the shared exporter dimension math
 * (`../dimensions.ts`) bound to the ODT page content width (the
 * `MATH_HOST_WIDTH_PX` raster width the ODT page uses). Public API
 * unchanged: call sites keep the width-free names.
 */
import { MATH_HOST_WIDTH_PX } from "../math-render";
import {
  computeMermaidFrameDims as computeMermaidFrameDimsAt,
  computeVegaLiteFrameDims as computeVegaLiteFrameDimsAt,
  fitFrameToPage as fitFrameToPageAt,
  viewerToPageScale,
  type DiagramFrameInput,
  type FrameDims,
} from "../dimensions";

export const ODT_PAGE_CONTENT_WIDTH_PX = MATH_HOST_WIDTH_PX;

export const VIEWER_TO_PAGE_SCALE = viewerToPageScale(
  ODT_PAGE_CONTENT_WIDTH_PX,
);

export function fitFrameToPage(
  logicalWidthPx: number,
  logicalHeightPx: number,
  contentWidthPx: number = ODT_PAGE_CONTENT_WIDTH_PX,
): FrameDims {
  return fitFrameToPageAt(contentWidthPx, logicalWidthPx, logicalHeightPx);
}

export function computeMermaidFrameDims(input: {
  availableWidthPx?: number;
  naturalWidthPx: number;
  naturalHeightPx: number;
  maxWidth: number;
  fitToWidth: boolean;
}): FrameDims {
  return computeMermaidFrameDimsAt({
    ...input,
    pageContentWidthPx: ODT_PAGE_CONTENT_WIDTH_PX,
  });
}

export function computeVegaLiteFrameDims(
  input: Omit<DiagramFrameInput, "pageContentWidthPx" | "maxWidth">,
): FrameDims {
  return computeVegaLiteFrameDimsAt({
    ...input,
    pageContentWidthPx: ODT_PAGE_CONTENT_WIDTH_PX,
  });
}
