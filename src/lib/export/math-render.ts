/**
 * Math rendering for exports — back-compat barrel (Phase 5A.3 split).
 *
 * The implementation now lives in:
 *   - `math-ml.ts`          KaTeX → MathML (ODT/EPUB native math)
 *   - `raster/capture.ts`   capture pipeline internals, capture environment
 *                           (raster sandbox), fonts, timing instrumentation
 *   - `raster/crop.ts`      pinned legacy bitmap-crop reference helpers
 *   - `raster/math-png.ts`  public PNG raster API (render, batch, cache)
 *
 * Every pre-split export is re-exported here unchanged so import sites
 * (`from "../math-render"`, `from "$lib/export/math-render"`) keep working.
 */
export { renderMathToMathml, type MathmlRenderOptions } from "./math-ml";
export {
  MAX_MATH_RASTER_AXIS_PX,
  MATH_HOST_WIDTH_PX,
  analyzeCapture,
  captureElementToPng,
  ensureMathFontsLoaded,
  measureMathVisualBounds,
  setMathRasterSandboxEnabled,
  setMathRasterTimingSink,
  stabilizeSvgForRaster,
  type CapturedElementPng,
  type MathPngOptions,
  type MathRasterTimings,
  type MathRasterTimingSink,
  type RenderedMathPng,
} from "./raster/capture";
export { measureMathIntrinsicWidth } from "./raster/measure";
export {
  MATH_RASTER_CACHE_LIMIT,
  clearMathRasterCache,
  computeDomMatchScale,
  mathPngCacheKey,
  renderMathToPng,
  renderMathToPngBatch,
  warmMathRasterCache,
} from "./raster/math-png";
export {
  cropTransparentBounds,
  cropTransparentRows,
  trimVerticalToInk,
} from "./raster/crop";
