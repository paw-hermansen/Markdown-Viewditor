/**
 * Natural-width measurement for math blocks in layout cells.
 *
 * Uses the capture host's KaTeX layout when a DOM is available (the same
 * renderer and typography as raster math, minus the canvas capture), with a
 * deterministic fallback for headless/unit-test environments.
 */
import {
  ensureCaptureEnvironment,
  ensureHost,
  ensureMathFontsLoaded,
  measureMathVisualBounds,
  prepareMathPng,
  type MathPngOptions,
} from "./capture";
import { CAPTURE_HOST_STYLE } from "./math-png";

function fallbackMathWidth(opts: MathPngOptions): number {
  // Strip TeX controls/markup, then use a conservative average advance.
  const visible = opts.tex
    .replace(/\\[a-zA-Z]+/g, "x")
    .replace(/[{}^_\s]/g, "");
  const chars = Math.max(1, visible.length);
  const fontSize = opts.targetFontSize ?? 16;
  return Math.max(1, Math.ceil(chars * 0.62 * fontSize));
}

/**
 * Intrinsic display width in logical CSS px (before any cell clamp). Display
 * measurement shrink-wraps so a natural-track cell hugs the formula/tag box.
 */
export async function measureMathIntrinsicWidth(
  opts: MathPngOptions,
): Promise<number> {
  const measuredOpts: MathPngOptions = {
    ...opts,
    // Measure the natural box, not the page-wide display box.
    intrinsicDisplay: opts.displayMode === true ? true : opts.intrinsicDisplay,
    compactDisplay: opts.displayMode === true ? true : opts.compactDisplay,
  };
  let prepared;
  try {
    prepared = prepareMathPng(measuredOpts);
  } catch {
    return fallbackMathWidth(opts);
  }
  const env = await ensureCaptureEnvironment();
  if (!env) return fallbackMathWidth(opts);
  const host = ensureHost(prepared.captureLayoutWidth, env.doc);
  if (!host) return fallbackMathWidth(opts);
  const previousFontSize = host.style.getPropertyValue("--katex-font-scale");
  try {
    const fontsize = opts.fontsize ?? 1;
    if (fontsize !== 1) {
      host.style.setProperty("--katex-font-scale", String(fontsize));
    } else {
      host.style.removeProperty("--katex-font-scale");
    }
    host.innerHTML = prepared.wrapperHtml;
    const style = env.doc.createElement("style");
    style.textContent = CAPTURE_HOST_STYLE;
    host.appendChild(style);
    await ensureMathFontsLoaded(env.doc);
    const target = host.firstElementChild as HTMLElement | null;
    if (!target) return fallbackMathWidth(opts);
    const bounds = measureMathVisualBounds(target);
    const width = (bounds.right - bounds.left) * prepared.dimScale;
    return Number.isFinite(width) && width > 0
      ? Math.ceil(width)
      : fallbackMathWidth(opts);
  } catch {
    return fallbackMathWidth(opts);
  } finally {
    host.innerHTML = "";
    if (previousFontSize) {
      host.style.setProperty("--katex-font-scale", previousFontSize);
    } else {
      host.style.removeProperty("--katex-font-scale");
    }
  }
}
