/**
 * DOM measurement for foreignObject label conversion (fo-labels.ts): the
 * real-layout {@link FoLabelMetrics} implementation plus its two probes —
 * the baseline ratio and the page-zoom factor. Rect ratios make every
 * value zoom- and scale-invariant; the zoom probe normalizes computed font
 * sizes the same way `text-offsets.ts` does (WebKit reports declared/zoom
 * under page zoom). Kept in its own module so the conversion logic in
 * fo-labels.ts reads as label construction, not measurement.
 */
import type { FoLabelMetrics, LabelRect, RunStyle } from "./fo-labels";

/** The DOM metrics seam, or null when the environment has no layout. */
export function safeMetrics(): FoLabelMetrics | null {
  try {
    return domLabelMetrics();
  } catch {
    return null;
  }
}

/**
 * Real-layout measurement. Rect ratios make every value zoom- and
 * scale-invariant; the zoom probe normalizes computed font sizes the same
 * way `text-offsets.ts` does (WebKit reports declared/zoom under page zoom).
 */
export function domLabelMetrics(): FoLabelMetrics | null {
  if (
    typeof document === "undefined" ||
    typeof document.createElement !== "function" ||
    typeof getComputedStyle !== "function"
  ) {
    return null;
  }
  const zoomFactor = measureZoomFactor();
  const ratioCache = new Map<string, number | null>();

  return {
    elementRect(el: Element): LabelRect | null {
      try {
        return rectOf(el.getBoundingClientRect());
      } catch {
        return null;
      }
    },
    elementRects(el: Element): LabelRect[] {
      try {
        return Array.from(el.getClientRects())
          .map((r) => rectOf(r))
          .filter(
            (r): r is LabelRect => r !== null && r.width > 0 && r.height > 0,
          );
      } catch {
        return [];
      }
    },
    rangeRects(range: Range): LabelRect[] {
      try {
        return Array.from(range.getClientRects())
          .map((r) => rectOf(r))
          .filter(
            (r): r is LabelRect => r !== null && r.width >= 0 && r.height > 0,
          );
      } catch {
        return [];
      }
    },
    runStyle(el: Element): RunStyle {
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize);
      return {
        fontFamily: cs.fontFamily || null,
        fontSizePx: Number.isFinite(size) ? size * zoomFactor : 0,
        fontWeight: cs.fontWeight || null,
        fontStyle: cs.fontStyle || null,
        textDecoration: cs.textDecorationLine || cs.textDecoration || null,
        color: cs.color || null,
      };
    },
    baselineRatio(style: RunStyle): number | null {
      const key = `${style.fontFamily}|${style.fontWeight}|${style.fontStyle}`;
      if (!ratioCache.has(key)) {
        ratioCache.set(key, measureBaselineRatio(style));
      }
      return ratioCache.get(key) ?? null;
    },
    backgroundOf(el: Element): string | null {
      try {
        const cs = getComputedStyle(el);
        const bg = cs.backgroundColor;
        if (
          !bg ||
          bg === "transparent" ||
          /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(bg)
        ) {
          return null;
        }
        return bg;
      } catch {
        return null;
      }
    },
  };
}

/**
 * Baseline offset as a fraction of the font's content-box height. A hidden
 * sample line is laid out in the page's font context; a zero-size
 * `vertical-align: baseline` probe sits on its baseline, so
 * `probe.bottom - sample.top` is the ascent and `sample.height` the
 * ascent+descent of the same box type that `Range.getClientRects` reports
 * for text runs.
 */
export function measureBaselineRatio(style: RunStyle): number | null {
  try {
    const sample = document.createElement("span");
    sample.style.cssText =
      "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;line-height:normal;font-size:100px";
    if (style.fontFamily) sample.style.fontFamily = style.fontFamily;
    if (style.fontWeight) sample.style.fontWeight = style.fontWeight;
    if (style.fontStyle) sample.style.fontStyle = style.fontStyle;
    sample.textContent = "Hxg";
    const probe = document.createElement("span");
    probe.style.cssText =
      "display:inline-block;width:0;height:0;vertical-align:baseline";
    sample.appendChild(probe);
    document.body.appendChild(sample);
    try {
      const box = sample.getBoundingClientRect();
      const baseline = probe.getBoundingClientRect().bottom;
      if (!Number.isFinite(box.height) || box.height <= 0) return null;
      const ratio = (baseline - box.top) / box.height;
      return Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? ratio : null;
    } finally {
      sample.remove();
    }
  } catch {
    return null;
  }
}

export function measureZoomFactor(): number {
  try {
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;font-size:100px;line-height:1";
    const host = document.createElement("div");
    host.style.cssText =
      "position:absolute;left:-9999px;top:0;visibility:hidden";
    host.appendChild(probe);
    document.body.appendChild(host);
    try {
      const reported = parseFloat(getComputedStyle(probe).fontSize);
      // Engines that resolve computed font sizes against the true size
      // report the declared probe size (factor 1); WebKit under page zoom
      // reports declared/zoom.
      return Number.isFinite(reported) && Math.abs(reported - 100) > 0.01
        ? 100 / reported
        : 1;
    } finally {
      host.remove();
    }
  } catch {
    return 1;
  }
}

function rectOf(rect: DOMRect): LabelRect | null {
  if (!rect || !Number.isFinite(rect.x) || !Number.isFinite(rect.y))
    return null;
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}
