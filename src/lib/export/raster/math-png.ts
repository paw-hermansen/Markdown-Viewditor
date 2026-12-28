/**
 * The public math→PNG raster API: `renderMathToPng`, the batched
 * `renderMathToPngBatch`, the cross-export LRU cache with its warm/clear
 * hooks, and the DOM-match scale helper.
 *
 * Split out of `math-render.ts` (Phase 5A.3). The capture pipeline
 * internals live in `capture.ts`; this module owns the option and cache
 * layer on top of them.
 */
import { currentZoom } from "$lib/stores/zoom.svelte";
import {
  MATH_TAG_PAIR_CLASS,
  shouldPairMathTag,
} from "$lib/extensions/katex/math-tag-fit";
import {
  MATH_HOST_WIDTH_PX,
  buildCaptureRoot,
  cropMathCapture,
  currentRasterTimingSink,
  documentCssText,
  encodeMathPng,
  ensureCaptureEnvironment,
  ensureHost,
  ensureMathFontsLoaded,
  measureCaptureGeometry,
  prepareMathPng,
  rasterNow,
  stabilizeSvgForRaster,
  type CaptureGeometry,
  type MathPngOptions,
  type PreparedMathPng,
  type RenderedMathPng,
} from "./capture";

/** Part of the public raster API; implemented in `capture.ts` (it feeds
 * the `matchDomInk` rescale step of `cropMathCapture`). */
export { computeDomMatchScale } from "./capture";

/**
 * Host rules injected alongside the wrapper: the `--katex-font-scale`
 * multiplier and the tag-placement fixes (KaTeX CSS has no combined rule,
 * so the tag would overlap the formula when both options are active).
 * The `[data-align="right"]` rules mirror the viewer's
 * `.katex-block[data-align="right"]` rules in markdown.css — the capture
 * host lives outside `.viewer-content`, so they are restated here.
 * Shared by the single and batch capture paths.
 */
/**
 * Styles for the hidden capture host. Mirrors the display-math rules in
 * markdown.css ("Display-math equation-number space contract") — the host
 * sits outside `.viewer-content`, so the viewer's scoped rules never reach
 * it. Keep the two in sync (pinned by
 * extensions/katex/__tests__/align-styles.test.ts). Pair mode is applied
 * by JS after the wrapper is mounted (`applyCaptureTagFit`, sharing
 * `shouldPairMathTag` with the viewer), and `[data-hug-tag]` mirrors the
 * viewer's hug-width layout-cell selector. When pair mode is not active,
 * tagged captures keep the stock margin placement (the number at the page
 * edge).
 */
export const CAPTURE_HOST_STYLE = `.katex { font-size: calc(1.21em * var(--katex-font-scale, 1)); }
.katex-display > .katex > .katex-html > .tag { padding-left: 1em; }
.katex-display.leqno > .katex > .katex-html > .tag { padding-left: 0; padding-right: 1em; }
[data-align="left"] .katex-display.fleqn > .katex { padding-left: 0; }
[data-align="right"] .katex-display > .katex { text-align: right; }
[data-align="left"][data-tag="right"]:not([data-tag-multiline]) .katex-display > .katex > .katex-html { display: flex; align-items: baseline; }
[data-align="left"][data-tag="right"]:not([data-tag-multiline]) .katex-display > .katex > .katex-html > .tag { position: static; margin-left: auto; }
[data-align="right"][data-tag="left"]:not([data-tag-multiline]) .katex-display > .katex > .katex-html { display: flex; align-items: baseline; }
[data-align="right"][data-tag="left"]:not([data-tag-multiline]) .katex-display > .katex > .katex-html > .tag { position: static; margin-right: auto; }
[data-align="left"][data-tag="left"] .katex-display > .katex > .katex-html > .tag { position: static; }
[data-align="right"] .katex-display:not(.leqno) > .katex > .katex-html > .tag { position: static; }
[data-tag-multiline] .katex-display > .katex > .katex-html > .tag { position: static; }
.katex-pair .katex-display > .katex > .katex-html > .tag { position: static; }
[data-hug-tag] .katex-display > .katex > .katex-html > .tag { position: static; }
[data-compact-display] .katex-display { margin: 0; }
.katex-display > .katex { position: relative; }
.katex-display > .katex > .katex-mathml { left: 0; }`;

/**
 * Apply the viewer's display-math tag placement switch to a mounted capture
 * wrapper. Centered tagged math whose formula + 2 × tag box does not fit the
 * capture container joins the line box (pair mode) instead of keeping the
 * stock absolute number placement, which would paint the tag under an
 * over-wide formula. Hug-width captures are handled by `[data-hug-tag]` CSS.
 */
function applyCaptureTagFit(wrapper: HTMLElement, opts: MathPngOptions): void {
  if (!opts.displayMode || opts.hugTag) return;
  if (!wrapper.hasAttribute("data-tag")) return;
  if (wrapper.hasAttribute("data-hug-tag")) return;
  wrapper.classList.toggle(MATH_TAG_PAIR_CLASS, shouldPairMathTag(wrapper));
}

/**
 * Render a LaTeX expression to a PNG bitmap by mounting KaTeX's HTML
 * output in a hidden off-screen container and capturing it via
 * `html2canvas-pro`. Used by the ODT exporter when the user opts to embed
 * formulas as raster images instead of editable MathML.
 *
 * The function depends on a browser DOM (`document`, `document.fonts`,
 * `OffscreenCanvas`). In environments without those it throws — callers
 * (the ODT exporter) catch the throw and fall back to the MathML path.
 *
 * @param options - Rendering options (see `MathPngOptions`).
 * @returns The PNG bytes and logical dimensions in CSS px.
 */
export async function renderMathToPng(
  opts: MathPngOptions,
): Promise<RenderedMathPng> {
  // Cross-export cache hit (Phase 5): keyed on the options AND the
  // capture-environment fingerprint, so a hit is exactly the pixels a
  // fresh render would produce — and zoom/theme/DPR drift keys out
  // naturally instead of serving stale pixels.
  const envFp = rasterEnvFingerprint();
  const cacheKey = rasterCacheKey(opts, envFp);
  const cached = mathRasterCache.get(cacheKey);
  if (cached) {
    // Refresh LRU position.
    mathRasterCache.delete(cacheKey);
    mathRasterCache.set(cacheKey, cached);
    return {
      png: cached.png.slice(),
      widthPx: cached.widthPx,
      heightPx: cached.heightPx,
    };
  }

  // ── Raster timing (inert unless a sink is installed) ──
  const timingSink = currentRasterTimingSink();
  const timed = timingSink !== null;
  const totalStart = rasterNow();
  let katexRenderMs = 0;
  let html2canvasLoadMs = 0;
  let fontWaitMs = 0;
  let rafSettleMs = 0;
  let measureMs = 0;
  let html2canvasMs = 0;
  let scansMs = 0;
  let encodeMs = 0;

  const prepared = prepareMathPng(opts);
  const { captureLayoutWidth, dimScale } = prepared;
  katexRenderMs = prepared.katexRenderMs;

  // The browser-side dependencies are required for the raster pipeline.
  // Returning a clear error lets the ODT exporter fall back to MathML.
  const env = await ensureCaptureEnvironment();
  if (!env) {
    throw new Error("renderMathToPng: no DOM available");
  }
  const host = ensureHost(captureLayoutWidth, env.doc);
  if (!host) {
    throw new Error("renderMathToPng: no DOM available");
  }
  // html2canvas-pro (maintained fork of html2canvas) measures canvas font
  // metrics via `measureText().fontBoundingBox*`, which honors KaTeX's
  // italic font style and weight without patching. It also paints inline
  // `<svg>` elements at correct coordinates — stock html2canvas 1.4.1
  // mis-positions absolutely positioned SVGs (upstream #3047), which
  // dropped KaTeX's tall-brace extenders (e.g. `\begin{cases}`) from
  // rasterized math. Keep `scale` explicit: pro otherwise defaults it to
  // `devicePixelRatio`, which would change output bitmap dimensions.
  const html2canvasLoadStart = timed ? rasterNow() : 0;
  const html2canvas = (await import("html2canvas-pro")).default;
  if (timed) html2canvasLoadMs = rasterNow() - html2canvasLoadStart;

  // Apply fontsize scaling via CSS variable. KaTeX's .katex font-size is
  // overridden by the rule injected into the host element.
  const fontsize = opts.fontsize ?? 1.0;
  if (fontsize !== 1.0) {
    host.style.setProperty("--katex-font-scale", String(fontsize));
  } else {
    host.style.removeProperty("--katex-font-scale");
  }

  host.innerHTML = prepared.wrapperHtml;

  // Re-inject the --katex-font-scale CSS rule after innerHTML (which clears
  // all children including the style element created in ensureHost).
  // Also inject the fleqn+leqno fix so the tag doesn't overlap the formula
  // when both options are active (KaTeX CSS has no combined rule).
  const fontStyle = document.createElement("style");
  fontStyle.textContent = CAPTURE_HOST_STYLE;
  host.appendChild(fontStyle);

  try {
    // Wait for the woff2 KaTeX fonts (already loaded by the document) so the
    // text isn't captured as the fallback font's glyphs. One-time per
    // session (memoized — see ensureMathFontsLoaded).
    const fontWaitStart = timed ? rasterNow() : 0;
    await ensureMathFontsLoaded(env.doc);
    if (timed) fontWaitMs = rasterNow() - fontWaitStart;
    // Two RAFs let layout settle before capture.
    const rafSettleStart = timed ? rasterNow() : 0;
    if (typeof requestAnimationFrame !== "undefined") {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }
    if (timed) rafSettleMs = rasterNow() - rafSettleStart;

    const measureStart = timed ? rasterNow() : 0;
    const target = host.firstElementChild as HTMLElement | null;
    if (!target) throw new Error("renderMathToPng: empty render");
    applyCaptureTagFit(target, prepared.opts);
    const geom = measureCaptureGeometry(target, prepared);
    if (timed) measureMs = rasterNow() - measureStart;

    // Save the target's exact style and position for the restore below.
    const originalTargetStyle = target.getAttribute("style");
    const originalParent = target.parentNode;
    const originalNextSibling = target.nextSibling;

    let canvas: HTMLCanvasElement;
    let captureRoot: HTMLElement | null = null;
    try {
      captureRoot = buildCaptureRoot(target, geom);
      host.appendChild(captureRoot);

      const html2canvasStart = timed ? rasterNow() : 0;
      canvas = await html2canvas(captureRoot, {
        backgroundColor: null,
        scale: geom.effectiveScale,
        logging: false,
        width: geom.captureCssW,
        height: geom.captureCssH,
        windowWidth: geom.captureCssW + 200,
        windowHeight: geom.captureCssH + 200,
        onclone: (doc: Document) => stabilizeSvgForRaster(doc),
      });
      if (timed) html2canvasMs = rasterNow() - html2canvasStart;
    } finally {
      // Restore the exact inline style and original position even when
      // html2canvas rejects, then detach the temporary root.
      if (originalTargetStyle === null) {
        target.removeAttribute("style");
      } else {
        target.setAttribute("style", originalTargetStyle);
      }
      if (originalParent) {
        if (originalNextSibling?.parentNode === originalParent) {
          originalParent.insertBefore(target, originalNextSibling);
        } else {
          originalParent.appendChild(target);
        }
      }
      captureRoot?.remove();
    }

    const scansStart = timed ? rasterNow() : 0;
    const katexEl = host.querySelector(".katex") as HTMLElement | null;
    const cropped = cropMathCapture(canvas, prepared, geom, katexEl);
    if (timed) scansMs = rasterNow() - scansStart;

    const encodeStart = timed ? rasterNow() : 0;
    const rendered = await encodeMathPng(cropped, dimScale);
    if (timed) encodeMs = rasterNow() - encodeStart;
    cachePut(cacheKey, rendered);

    if (timed && timingSink) {
      const totalMs = rasterNow() - totalStart;
      const known =
        katexRenderMs +
        html2canvasLoadMs +
        fontWaitMs +
        rafSettleMs +
        measureMs +
        html2canvasMs +
        scansMs +
        encodeMs;
      timingSink({
        source: "renderMathToPng",
        sandboxed: env.sandboxed,
        katexRenderMs,
        html2canvasLoadMs,
        fontWaitMs,
        rafSettleMs,
        measureMs,
        html2canvasMs,
        scansMs,
        encodeMs,
        otherMs: Math.max(0, totalMs - known),
        totalMs,
      });
    }

    return rendered;
  } finally {
    // Never leave a failed render in the shared host. This also runs after
    // PNG encoding failures, not only after the html2canvas call.
    host.innerHTML = "";
  }
}

/**
 * Render several formulas through ONE html2canvas document clone and
 * slice each formula's capture region out of the shared canvas (Phase 2 of
 * the raster path plan). The per-formula whole-document clone was the
 * dominant export cost — it scales with document size — and one clone per
 * batch removes it.
 *
 * Output is bit-identical to per-formula `renderMathToPng` calls: every
 * formula is mounted, measured and cropped with the shared pipeline above,
 * at integer offsets within the batch canvas (the batch-slice spike proved
 * slicing is translation-identical — testing/tools/raster-bench). Each
 * formula's capture root carries `counter-reset: katexEqnNo mmlEqnNo` so
 * equation numbers restart per formula exactly as in single captures.
 *
 * Formulas whose effective raster scale is clamped below `resolution`
 * (bitmap too large for the axis limit) fall back to the single path —
 * fractional-scale slicing is not covered by the spike.
 */
export async function renderMathToPngBatch(
  items: MathPngOptions[],
): Promise<RenderedMathPng[]> {
  if (items.length === 0) return [];
  if (items.length === 1) return [await renderMathToPng(items[0])];

  const timingSink = currentRasterTimingSink();
  const timed = timingSink !== null;
  const totalStart = rasterNow();
  let katexRenderMs = 0;
  let html2canvasLoadMs = 0;
  let fontWaitMs = 0;
  let rafSettleMs = 0;
  let measureMs = 0;
  let html2canvasMs = 0;
  let scansMs = 0;
  let encodeMs = 0;

  const prepared = items.map(prepareMathPng);
  katexRenderMs = prepared.reduce((sum, p) => sum + p.katexRenderMs, 0);

  const env = await ensureCaptureEnvironment();
  if (!env) {
    throw new Error("renderMathToPngBatch: no DOM available");
  }
  const host = ensureHost(MATH_HOST_WIDTH_PX, env.doc);
  if (!host) {
    throw new Error("renderMathToPngBatch: no DOM available");
  }
  // Fresh host state: no wrapper, no stale font-scale variable.
  host.innerHTML = "";
  host.style.removeProperty("--katex-font-scale");
  const fontStyle = document.createElement("style");
  fontStyle.textContent = CAPTURE_HOST_STYLE;
  host.appendChild(fontStyle);

  interface Slot {
    index: number;
    prepared: PreparedMathPng;
    geom: CaptureGeometry;
    captureRoot: HTMLElement;
    katexEl: HTMLElement | null;
    offsetCss: number;
  }

  const results: Array<RenderedMathPng | undefined> = items.map(
    () => undefined,
  );
  const singleIndices: number[] = [];
  const envFp = rasterEnvFingerprint();
  try {
    const fontWaitStart = timed ? rasterNow() : 0;
    await ensureMathFontsLoaded(env.doc);
    if (timed) fontWaitMs = rasterNow() - fontWaitStart;
    const html2canvasLoadStart = timed ? rasterNow() : 0;
    const html2canvas = (await import("html2canvas-pro")).default;
    if (timed) html2canvasLoadMs = rasterNow() - html2canvasLoadStart;

    // Mount every wrapper in its own fixed-width holder so the batch shares
    // one layout settle while each formula keeps the single path's layout
    // width (display math fills its holder; inline math shrink-wraps).
    // Two inline wrappers never share a line box.
    interface Pending {
      index: number;
      prepared: PreparedMathPng;
      wrapper: HTMLElement;
      holder: HTMLElement;
    }
    const pending: Pending[] = [];
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      const holder = document.createElement("div");
      holder.style.width = `${p.captureLayoutWidth}px`;
      const tmp = document.createElement("div");
      tmp.innerHTML = p.wrapperHtml;
      const wrapper = tmp.firstElementChild as HTMLElement;
      const fontsize = p.opts.fontsize ?? 1.0;
      if (fontsize !== 1.0) {
        wrapper.style.setProperty("--katex-font-scale", String(fontsize));
      }
      holder.appendChild(wrapper);
      host.appendChild(holder);
      pending.push({ index: i, prepared: p, wrapper, holder });
    }

    // One layout settle for the whole batch — the per-formula settles of
    // the single path are amortized here. Pair-mode measurement needs the
    // settled layout, so it runs after the settle and before geometry.
    const rafSettleStart = timed ? rasterNow() : 0;
    if (typeof requestAnimationFrame !== "undefined") {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }
    if (timed) rafSettleMs = rasterNow() - rafSettleStart;

    const slots: Slot[] = [];
    const measureStart = timed ? rasterNow() : 0;
    for (const item of pending) {
      applyCaptureTagFit(item.wrapper, item.prepared.opts);
      const geom = measureCaptureGeometry(item.wrapper, item.prepared);
      if (!Number.isInteger(geom.effectiveScale)) {
        item.holder.remove();
        singleIndices.push(item.index);
        continue;
      }
      const captureRoot = buildCaptureRoot(item.wrapper, geom);
      captureRoot.style.setProperty("counter-reset", "katexEqnNo mmlEqnNo");
      item.holder.remove();
      slots.push({
        index: item.index,
        prepared: item.prepared,
        geom,
        captureRoot,
        katexEl: item.wrapper.querySelector(".katex"),
        offsetCss: 0,
      });
    }
    if (timed) measureMs = rasterNow() - measureStart;

    // Group by effective raster scale — html2canvas takes one scale per
    // call. All batched scales are integers (see the fallback above), so
    // every slice offset lands on exact device pixels.
    const groups = new Map<number, Slot[]>();
    for (const slot of slots) {
      const group = groups.get(slot.geom.effectiveScale) ?? [];
      group.push(slot);
      groups.set(slot.geom.effectiveScale, group);
    }

    for (const [scale, group] of groups) {
      const maxW = Math.max(...group.map((s) => s.geom.captureCssW));
      let totalH = 0;
      for (const slot of group) {
        slot.offsetCss = totalH;
        totalH += slot.geom.captureCssH;
      }
      const batchRoot = document.createElement("div");
      batchRoot.style.position = "absolute";
      batchRoot.style.left = "0";
      batchRoot.style.top = "0";
      batchRoot.style.width = `${maxW}px`;
      batchRoot.style.height = `${totalH}px`;
      for (const slot of group) {
        slot.captureRoot.style.top = `${slot.offsetCss}px`;
        batchRoot.appendChild(slot.captureRoot);
      }
      host.appendChild(batchRoot);
      try {
        const html2canvasStart = timed ? rasterNow() : 0;
        const canvas: HTMLCanvasElement = await html2canvas(batchRoot, {
          backgroundColor: null,
          scale,
          logging: false,
          width: maxW,
          height: totalH,
          windowWidth: maxW + 200,
          windowHeight: totalH + 200,
          onclone: (doc: Document) => stabilizeSvgForRaster(doc),
        });
        if (timed) html2canvasMs = rasterNow() - html2canvasStart;

        for (const slot of group) {
          const y = Math.round(slot.offsetCss * scale);
          const slice = document.createElement("canvas");
          slice.width = slot.geom.bitmapW;
          slice.height = slot.geom.bitmapH;
          const ctx = slice.getContext("2d");
          if (!ctx) {
            throw new Error("renderMathToPngBatch: no 2d context");
          }
          ctx.drawImage(
            canvas,
            0,
            y,
            slot.geom.bitmapW,
            slot.geom.bitmapH,
            0,
            0,
            slot.geom.bitmapW,
            slot.geom.bitmapH,
          );
          const scansStart = timed ? rasterNow() : 0;
          const cropped = cropMathCapture(
            slice,
            slot.prepared,
            slot.geom,
            slot.katexEl,
          );
          if (timed) scansMs = rasterNow() - scansStart;
          const encodeStart = timed ? rasterNow() : 0;
          const rendered = await encodeMathPng(cropped, slot.prepared.dimScale);
          if (timed) encodeMs = rasterNow() - encodeStart;
          results[slot.index] = rendered;
          cachePut(rasterCacheKey(items[slot.index], envFp), rendered);
        }
      } finally {
        batchRoot.remove();
      }
    }
  } finally {
    host.innerHTML = "";
  }

  // Fractional-scale fallbacks render through the single path (the host is
  // free again at this point).
  for (const i of singleIndices) {
    results[i] = await renderMathToPng(items[i]);
  }

  if (timed && timingSink) {
    const totalMs = rasterNow() - totalStart;
    const known =
      katexRenderMs +
      html2canvasLoadMs +
      fontWaitMs +
      rafSettleMs +
      measureMs +
      html2canvasMs +
      scansMs +
      encodeMs;
    timingSink({
      source: "renderMathToPngBatch",
      sandboxed: env.sandboxed,
      katexRenderMs,
      html2canvasLoadMs,
      fontWaitMs,
      rafSettleMs,
      measureMs,
      html2canvasMs,
      scansMs,
      encodeMs,
      otherMs: Math.max(0, totalMs - known),
      totalMs,
    });
  }

  return results.map((result, i) => {
    if (!result) {
      throw new Error(`renderMathToPngBatch: item ${i} was not rendered`);
    }
    return result;
  });
}

/* ──────────────────── cross-export PNG cache (Phase 5) ──────────────── */

/**
 * Session-level LRU of rendered math PNGs shared by every exporter and
 * every export run (Phase 5 of the raster path plan). Re-exports and
 * multi-format sessions of the same document are cache hits instead of
 * re-captures.
 *
 * Safety is key-level, not time-level: every entry is keyed on the
 * formula, its options AND a capture-environment fingerprint (page zoom,
 * devicePixelRatio, and the document's stylesheet text — a custom theme
 * switch changes it). A capture is a deterministic function of those
 * (KaTeX fonts load deterministically since Phase 1, and the capture host
 * pins its own font/line-height/ink), so a hit returns exactly the pixels
 * a fresh render would produce — and any drift in the conditions produces
 * a different key, never a stale hit.
 */
const mathRasterCache = new Map<string, RenderedMathPng>();

export const MATH_RASTER_CACHE_LIMIT = 256;

/** Drop the cross-export cache (tests; theme/zoom changes need no drop —
 * the fingerprint keys them out naturally). */
export function clearMathRasterCache(): void {
  mathRasterCache.clear();
}

/** The capture-environment fingerprint: everything beyond the options
 * that can change the captured pixels. */
function rasterEnvFingerprint(): string {
  // FNV-1a over the stylesheet text; cheap (sub-ms) and stable.
  const css = documentCssText();
  let hash = 0x811c9dc5;
  for (let i = 0; i < css.length; i++) {
    hash ^= css.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const zoom = typeof currentZoom === "function" ? currentZoom() : 1;
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio : 1;
  return `${(hash >>> 0).toString(36)}-z${zoom}-d${dpr}`;
}

function rasterCacheKey(opts: MathPngOptions, envFp: string): string {
  return `${mathPngCacheKey(opts)}|env:${envFp}`;
}

function cachePut(key: string, raster: RenderedMathPng): void {
  if (mathRasterCache.size >= MATH_RASTER_CACHE_LIMIT) {
    const oldest = mathRasterCache.keys().next().value;
    if (oldest !== undefined) mathRasterCache.delete(oldest);
  }
  mathRasterCache.set(key, raster);
}

/** The cache key: every option that affects the captured bitmap. */
export function mathPngCacheKey(opts: MathPngOptions): string {
  return JSON.stringify([
    opts.tex,
    opts.displayMode === true,
    opts.resolution,
    opts.layoutWidthPx ?? MATH_HOST_WIDTH_PX,
    opts.targetFontSize ?? null,
    opts.trimToInk === true,
    opts.color ?? null,
    opts.matchDomInk === true,
    opts.leqno ?? null,
    opts.fleqn ?? null,
    opts.align ?? null,
    opts.fontsize ?? null,
    opts.hugTag === true,
    opts.intrinsicDisplay ?? null,
    opts.compactDisplay === true,
  ]);
}

/**
 * Pre-render a whole formula set in batched captures so the sequential
 * per-formula calls of an export walk are cache hits (Phase 2 of the raster
 * path plan). Entries land in the cross-export cache (Phase 5); items the
 * caller mispredicts simply render per-formula later. Best-effort.
 */
export async function warmMathRasterCache(
  items: MathPngOptions[],
): Promise<void> {
  const envFp = rasterEnvFingerprint();
  const misses = new Map<string, MathPngOptions>();
  for (const item of items) {
    const key = rasterCacheKey(item, envFp);
    if (mathRasterCache.has(key) || misses.has(key)) continue;
    misses.set(key, item);
  }
  if (misses.size === 0) return;
  // The batch renders fresh and stores each result under its own key —
  // deliberately not consult the cache itself (the raster-bench
  // batch-vs-single acceptance depends on real captures).
  await renderMathToPngBatch([...misses.values()]);
}
