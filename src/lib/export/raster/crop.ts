/**
 * Pure bitmap crop utilities for captured math PNGs.
 *
 * Split out of `math-render.ts` (Phase 5A.3). `cropTransparentBounds` /
 * `trimVerticalToInk` are the pinned reference semantics of the legacy
 * crop chain; the merged alpha pass (`analyzeCapture` in `capture.ts`)
 * must reproduce their boundaries exactly — the raster-bench A↔C read
 * compares both pipelines on real engine output.
 */

/**
 * Strip background-colored rows or columns from `canvas`, returning a
 * new canvas (or the input itself if no crop is possible).
 *
 * For **vertical** cropping (`direction = "vertical"`), equal amounts
 * are stripped from top and bottom to preserve the formula's natural
 * vertical centering. The `bufferCssPx` caps how many rows are removed
 * on each side.
 *
 * For **horizontal** cropping (`direction = "horizontal"`), symmetric
 * cropping removes equal columns from both sides to preserve the
 * formula's position relative to the image center. The helper finds
 * the first and last columns containing formula pixels, retains a
 * small `edgeGuardPx` on both sides, and removes the same number of
 * columns from each side. If one side has no removable empty space,
 * no unequal crop is performed.
 *
 * The background color is sampled from the top-left pixel rather than
 * assumed transparent — html2canvas fills unoccupied pixels with the
 * element's computed background, which in many webviews is white (the
 * document body's background), not transparent. Sampling the corner
 * pixel lets us crop correctly against whatever fill html2canvas used.
 *
 * Returns the original canvas unchanged when 2D context, pixel data,
 * or no-content rows/columns can't be obtained, so callers can safely
 * chain it.
 *
 * Exported for unit testing with synthetic pixel data — jsdom doesn't
 * implement `getContext('2d').getImageData`, so the production path
 * can't be exercised end-to-end in jsdom. Since the merged alpha pass
 * (`analyzeCapture`, Phase 3 of the raster path plan) these helpers are
 * also the **pinned reference semantics** the merge must reproduce — the
 * raster-bench A↔C read compares both pipelines on real engine output.
 *
 * @param canvas - The html2canvas output (scaled by `effectiveScale`).
 * @param bufferCssPx - The amount of padding added at capture time.
 * @param scale - The effective pixel-scale multiplier.
 * @param direction - "vertical" for row cropping, "horizontal" for
 *   symmetric column cropping.
 */
export function cropTransparentBounds(
  canvas: HTMLCanvasElement,
  bufferCssPx: number,
  scale: number,
  direction: "vertical" | "horizontal",
): HTMLCanvasElement {
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const w = canvas.width;
  const h = canvas.height;
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return canvas;
  }

  // Sample the top-left pixel as the background reference.
  const TOLERANCE = 4;
  const bgR = data[0];
  const bgG = data[1];
  const bgB = data[2];
  const bgA = data[3];

  const matchesBg = (i: number): boolean =>
    Math.abs(data[i] - bgR) <= TOLERANCE &&
    Math.abs(data[i + 1] - bgG) <= TOLERANCE &&
    Math.abs(data[i + 2] - bgB) <= TOLERANCE &&
    Math.abs(data[i + 3] - bgA) <= TOLERANCE;

  if (direction === "vertical") {
    return cropVertical(canvas, data, w, h, matchesBg, bufferCssPx, scale);
  }
  return cropHorizontal(canvas, data, w, h, matchesBg, bufferCssPx, scale);
}

/**
 * Trim transparent/background rows from the top and bottom down to the ink,
 * keeping only a small edge guard. Unlike {@link cropTransparentBounds},
 * which strips just the symmetric capture buffer, this removes the retained
 * line box entirely. Used by the DOCX exporter (`trimToInk`): an inline
 * drawing sits with its bottom edge on the text baseline, so removing the
 * padding below the ink puts the ink bottom on the baseline in viewers that
 * cannot apply a `w:position` run shift.
 */
export function trimVerticalToInk(
  canvas: HTMLCanvasElement,
  scale: number,
): HTMLCanvasElement {
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const w = canvas.width;
  const h = canvas.height;
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return canvas;
  }

  // Sample the top-left pixel as the background reference (as
  // cropTransparentBounds does).
  const TOLERANCE = 4;
  const bgR = data[0];
  const bgG = data[1];
  const bgB = data[2];
  const bgA = data[3];
  const matchesBg = (i: number): boolean =>
    Math.abs(data[i] - bgR) <= TOLERANCE &&
    Math.abs(data[i + 1] - bgG) <= TOLERANCE &&
    Math.abs(data[i + 2] - bgB) <= TOLERANCE &&
    Math.abs(data[i + 3] - bgA) <= TOLERANCE;
  const rowHasContent = (y: number): boolean => {
    const base = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (!matchesBg(base + x * 4)) return true;
    }
    return false;
  };

  let first = -1;
  for (let y = 0; y < h; y++) {
    if (rowHasContent(y)) {
      first = y;
      break;
    }
  }
  let last = -1;
  for (let y = h - 1; y >= 0; y--) {
    if (rowHasContent(y)) {
      last = y;
      break;
    }
  }
  if (first < 0 || last < 0 || last < first) return canvas;

  // Retain a small edge guard so near-background antialiased edges survive
  // (same rationale as cropHorizontal's guard).
  const edgeGuardPx = Math.max(1, Math.round(2 * scale));
  const top = Math.max(0, first - edgeGuardPx);
  const bottom = Math.min(h, last + 1 + edgeGuardPx);
  if (top === 0 && bottom === h) return canvas;
  const newH = bottom - top;
  if (newH <= 0) return canvas;

  const trimmed = document.createElement("canvas");
  trimmed.width = w;
  trimmed.height = newH;
  const trimmedCtx = trimmed.getContext("2d");
  if (!trimmedCtx) return canvas;
  trimmedCtx.drawImage(canvas, 0, top, w, newH, 0, 0, w, newH);
  return trimmed;
}

function cropVertical(
  canvas: HTMLCanvasElement,
  data: Uint8ClampedArray,
  w: number,
  h: number,
  matchesBg: (i: number) => boolean,
  bufferCssPx: number,
  scale: number,
): HTMLCanvasElement {
  const rowHasContent = (y: number): boolean => {
    const base = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (!matchesBg(base + x * 4)) return true;
    }
    return false;
  };

  let firstContent = -1;
  for (let y = 0; y < h; y++) {
    if (rowHasContent(y)) {
      firstContent = y;
      break;
    }
  }
  let lastContent = -1;
  for (let y = h - 1; y >= 0; y--) {
    if (rowHasContent(y)) {
      lastContent = y;
      break;
    }
  }
  if (firstContent < 0 || lastContent < 0 || lastContent < firstContent) {
    return canvas;
  }

  const topEmpty = firstContent;
  const bottomEmpty = h - 1 - lastContent;
  const bufferPx = Math.max(0, Math.round(bufferCssPx * scale));
  const strip = Math.min(topEmpty, bottomEmpty, bufferPx);

  if (strip <= 0) return canvas;
  const newH = h - 2 * strip;
  if (newH <= 0) return canvas;

  const cropped = document.createElement("canvas");
  cropped.width = w;
  cropped.height = newH;
  const croppedCtx = cropped.getContext("2d");
  if (!croppedCtx) return canvas;
  croppedCtx.drawImage(canvas, 0, strip, w, newH, 0, 0, w, newH);
  return cropped;
}

function cropHorizontal(
  canvas: HTMLCanvasElement,
  data: Uint8ClampedArray,
  w: number,
  h: number,
  matchesBg: (i: number) => boolean,
  bufferCssPx: number,
  scale: number,
): HTMLCanvasElement {
  const colHasContent = (x: number): boolean => {
    for (let y = 0; y < h; y++) {
      if (!matchesBg((y * w + x) * 4)) return true;
    }
    return false;
  };

  let firstContent = -1;
  for (let x = 0; x < w; x++) {
    if (colHasContent(x)) {
      firstContent = x;
      break;
    }
  }
  let lastContent = -1;
  for (let x = w - 1; x >= 0; x--) {
    if (colHasContent(x)) {
      lastContent = x;
      break;
    }
  }
  if (firstContent < 0 || lastContent < 0 || lastContent < firstContent) {
    return canvas;
  }

  // Retain a small edge guard so near-background antialiased edges aren't
  // removed. At least 1 bitmap pixel.
  const edgeGuardPx = Math.max(1, Math.round(2 * scale));
  const bufferPx = Math.max(0, Math.round(bufferCssPx * scale));

  // How many columns can be removed from each side.
  const leftRemovable = Math.max(0, firstContent - edgeGuardPx);
  const rightRemovable = Math.max(0, w - 1 - lastContent - edgeGuardPx);

  // Cap at the buffer size.
  const leftCapped = Math.min(leftRemovable, bufferPx);
  const rightCapped = Math.min(rightRemovable, bufferPx);

  // Symmetric crop: remove the same amount from both sides.
  const symmetricCrop = Math.min(leftCapped, rightCapped);
  if (symmetricCrop <= 0) return canvas;

  const newW = w - 2 * symmetricCrop;
  if (newW <= 0) return canvas;

  const cropped = document.createElement("canvas");
  cropped.width = newW;
  cropped.height = h;
  const croppedCtx = cropped.getContext("2d");
  if (!croppedCtx) return canvas;
  croppedCtx.drawImage(canvas, symmetricCrop, 0, newW, h, 0, 0, newW, h);
  return cropped;
}

/**
 * Crop transparent/background rows from the top and bottom of `canvas`.
 * This is the legacy vertical-only helper, kept for backward compatibility
 * with existing callers. New code should use `cropTransparentBounds`.
 *
 * @deprecated Use `cropTransparentBounds(canvas, buffer, scale, "vertical")`.
 */
export function cropTransparentRows(
  canvas: HTMLCanvasElement,
  bufferCssPx: number,
  scale: number,
): HTMLCanvasElement {
  return cropTransparentBounds(canvas, bufferCssPx, scale, "vertical");
}
