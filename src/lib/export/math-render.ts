import katex from "katex";

// Side-effect: register the mhchem \ce and \pu macros on the global katex
// instance so chemical formulas (e.g. $\ce{H2O}$) and physical units
// (e.g. $\pu{123 kJ/mol}$) render in ODT/EPUB MathML exports. Ships inside
// katex; no extra dependency.
import "katex/contrib/mhchem";
import { base64ToBytes } from "$lib/utils/base64";
import { currentZoom } from "$lib/stores/zoom.svelte";
import {
  resolveMathAlign,
  type MathAlign,
} from "$lib/extensions/katex/renderer";

// Re-export the directive extractor for use by the export pipeline.
export { extractMathDirectives } from "$lib/extensions/directives";

/**
 * Fix MathML structural violations in KaTeX's MathML output so that
 * LibreOffice's strict parser can handle the formulas. Browsers and
 * MathJax are more forgiving; LibreOffice shows `¿` for unparseable
 * content such as dangling operators or illegally nested elements.
 *
 * Fixes applied:
 *   - Unwrap `<mi><munder>…</munder></mi>` → `<munder>…</munder>`.
 *   - Unwrap `<mo><mrow>…</mrow></mo>` → `<mrow>…</mrow>` (KaTeX wraps the
 *     base of `\underset` in `<mo>` instead of `<mrow>` when the base is
 *     a `\ce{}` expression).
 *   - Remove trailing empty `<mrow></mrow>` artefacts inside munder bodies.
 *   - Replace zero-width phantom `<mpadded width="0px"><mphantom>` with
 *     `<mrow/>`. KaTeX uses these as invisible bases for superscripts/
 *     subscripts in chemical formulas, but LibreOffice collapses them to
 *     nothing, leaving dangling `+`/`−` operators — hence `¿`.
 *   - Append `<mrow/>` after trailing `+`/`−`/`-` operators at the end of
 *     an `<mrow>`. LibreOffice's operator dictionary has no postfix entry
 *     for `+`/`−`, so it falls back to infix and expects a right operand.
 */
function sanitizeKaTeXMathml(mathml: string): string {
  let result = mathml;
  // <mi> (identifier) wrapping <munder> (underset) is illegal MathML —
  // KaTeX sometimes produces this when \underset{\text{…}}{\ce{…}} is
  // nested inside \ce{…}. Unwrap <mi>…</mi> around <munder>.
  result = result.replace(/<\s*mi\b[^>]*>\s*(<\s*munder\b[^>]*>)/g, "$1");
  result = result.replace(/(<\/munder>)\s*<\/mi>/g, "$1");
  // <mo> (operator) wrapping <mrow> is also illegal — KaTeX wraps the
  // \underset base in <mo> instead of <mrow> when the base is a \ce{}
  // expression. Unwrap <mo>…</mo> around <mrow>.
  result = result.replace(/<\s*mo\b[^>]*>\s*(<\s*mrow\b[^>]*>)/g, "$1");
  result = result.replace(/(<\/mrow>)\s*<\/mo>/g, "$1");
  // Remove trailing empty <mrow> artefacts inside munder bodies.
  result = result.replace(/<mrow>\s*<\/mrow>\s*(<\/mrow>)/g, "$1");
  // Replace KaTeX's zero-width phantom base (width="0px" mpadded
  // wrapping mphantom>mi>X) with an empty <mrow/>. LibreOffice treats
  // an empty row as {} — a valid operand — preventing dangling-operator
  // errors that manifest as ¿.
  result = result.replace(
    /<\s*mpadded\b[^>]*\bwidth\s*=\s*"0px"[^>]*>\s*<\s*mphantom\b[^>]*>\s*<\s*mi\b[^>]*>\s*X\s*<\/mi>\s*<\/mphantom>\s*<\/mpadded>\s*/g,
    "<mrow/>",
  );
  // Wrap bare <mo>+/-</mo> inside <msup>/<msub> in <mrow> so it becomes a
  // proper child element.  KaTeX puts charge signs like ^{−} as direct
  // children of <msup>: <msup><mrow/><mo>−</mo></msup>.  This is valid
  // MathML, but LibreOffice needs the operator to be inside an <mrow> so
  // it can be resolved as postfix (not infix).  The wrapper keeps msup's
  // child count at 2 (base + superscript).
  result = result.replace(
    /(<msu[bp]><mrow\/>)<mo\b([^>]*)>\s*([+−-])\s*<\/mo>(<\/msu[bp]>)/g,
    "$1<mrow><mo$2>$3</mo></mrow>$4",
  );
  // Append <mrow/> after trailing +/−/- at the end of any <mrow>.  The
  // empty <mrow/> provides the right operand that LibreOffice's operator
  // dictionary requires (it has no postfix entry for + or −).  Browsers
  // render this as a minimal-width empty group — essentially invisible.
  result = result.replace(
    /(<mo\b[^>]*>\s*[+−-]\s*<\/mo>)\s*(<\/mrow>)/g,
    "$1<mrow/>$2",
  );
  return result;
}

/**
 * Options for MathML rendering. These mirror the KaTeX options that
 * affect rendering output and can be set via directives. `align` is a
 * host-level paragraph property (it does not change the MathML); it
 * travels here so exporters can place the formula accordingly.
 */
export interface MathmlRenderOptions {
  align?: MathAlign;
  leqno?: boolean;
  fleqn?: boolean;
  fontsize?: number;
}

/**
 * Render a LaTeX string to MathML using KaTeX. Suitable for ODT and EPUB
 * export where native MathML support is available.
 *
 * @param tex - LaTeX source (without delimiters)
 * @param displayMode - true for display math ($$...$$), false for inline ($...$)
 * @param options - Optional directive-based KaTeX options
 * @returns MathML markup string (the <math> element only, no KaTeX wrapper)
 */
export function renderMathToMathml(
  tex: string,
  displayMode = false,
  options?: MathmlRenderOptions,
): string {
  const katexOpts: katex.KatexOptions = {
    output: "mathml",
    throwOnError: false,
    displayMode,
  };
  if (options) {
    if (options.leqno !== undefined) katexOpts.leqno = options.leqno;
    if (options.fleqn !== undefined) katexOpts.fleqn = options.fleqn;
  }

  const html = katex.renderToString(tex, katexOpts);
  // KaTeX wraps the <math> element in <span class="katex">...</span>.
  // Extract just the <math>...</math> portion for use in ODF/EPUB.
  const start = html.indexOf("<math");
  const end = html.lastIndexOf("</math>");
  if (start >= 0 && end >= 0) {
    let mathml = sanitizeKaTeXMathml(html.slice(start, end + "</math>".length));

    // Apply fontsize via <mstyle mathsize="..."> if non-default.
    const fontsize = options?.fontsize ?? 1.0;
    if (fontsize !== 1.0 && fontsize > 0) {
      const emSize = `${fontsize}em`;
      mathml = `<mstyle mathsize="${emSize}">${mathml}</mstyle>`;
    }

    return mathml;
  }
  // Fallback: return as-is if no <math> found
  return html;
}

/* ──────────────────── PNG rasterization ─────────────────────────────── */

export const MAX_MATH_RASTER_AXIS_PX = 4096;

/**
 * The font-size (CSS px) set on the off-screen KaTeX capture host.
 * KaTeX's `.katex { font: 1.21em ... }` multiplies this, so the actual
 * glyph size is `HOST_FONT_SIZE × 1.21`.  Keeping this larger than the
 * typical ODT body text (10pt ≈ 13px) and scaling the returned
 * dimensions down gives a *supersampling* effect — the bitmap has
 * more detail than the display size needs, producing sharp text.
 */
const HOST_FONT_SIZE = 16;

/**
 * Vertical safety buffer (CSS px) applied above and below the KaTeX
 * render before html2canvas captures it. Sized to comfortably absorb
 * the worst-case under-reporting of `getBoundingClientRect()` for
 * KaTeX's `.katex` element (KaTeX uses `.vlist > span { height: 0 }`
 * with positioned descendants, so the bbox can miss deep descenders
 * by 4–10 px in practice). After capture, `cropTransparentBounds` strips
 * only the added symmetric safety rows; the inline line box remains in the
 * image for stable baseline alignment. Keep this in sync with the cap inside
 * `cropTransparentBounds`.
 */
const BUFFER_PX = 20;

/**
 * Horizontal safety buffer (CSS px) added to both sides of the expanded
 * capture root. After capture, symmetric horizontal cropping removes
 * equal amounts from both sides to preserve the formula's centering
 * position. At effective raster scale `r`, the capture contains roughly
 * `round(20 * r)` bitmap pixels of removable horizontal safety space
 * on each side.
 */
const HORIZONTAL_BUFFER_PX = 20;

/**
 * Safety margin (CSS px) added around every side of a
 * {@link captureElementToPng} capture window. The capture is not the
 * element's border box: KaTeX ink routinely paints outside it (raised
 * superscripts, deep descenders — the box can under-report descenders by
 * 4–10px, see `BUFFER_PX`), and an element-bounds capture slices that ink
 * off ("$$x^2$$" lost the top of its superscript along the box's top-right
 * edge in label math). The window is grown by this margin on all sides and
 * the caller maps the bitmap back with the returned `offsetX`/`offsetY`.
 */
const CAPTURE_OVERFLOW_BUFFER_PX = 12;

export interface RenderedMathPng {
  png: Uint8Array;
  /** Logical width in CSS px, after cropping and target-font scaling.
   * This is the on-screen size of the formula and is what the consumer
   * should use for the displayed image size — typically by dividing by
   * 96 to convert CSS px to inches for ODT `svg:width`. The bitmap
   * inside `png` has more pixels (controlled by the resolution setting),
   * but those extra pixels only affect sharpness, not display size. */
  widthPx: number;
  /** Logical height in CSS px (see `widthPx`). */
  heightPx: number;
}

/**
 * Options for `renderMathToPng`. Using a named object makes the renderer
 * reusable by future exporters that may choose different layout widths
 * or font-size targets.
 */
export interface MathPngOptions {
  /** LaTeX source (without delimiters). */
  tex: string;
  /** True for display math ($$...$$), false for inline ($...$). */
  displayMode: boolean;
  /** Pixel-scale multiplier (1 = 96 DPI, 2 = Retina, etc.). Controls
   * bitmap sharpness only, not logical dimensions. */
  resolution: number;
  /** Page-like width (CSS px) used to lay out ordinary display math
   * and position equation tags. Defaults to `MATH_HOST_WIDTH_PX`. */
  layoutWidthPx?: number;
  /** If set, the returned `widthPx`/`heightPx` are scaled down by
   * `targetFontSize / HOST_FONT_SIZE` so the ODT image displays at
   * the target font size while the bitmap retains the full sharpness
   * of the larger host render (supersampling). */
  targetFontSize?: number;
  /** Trim transparent rows above and below the ink after capture (a small
   * edge guard is kept). The DOCX exporter sets this for raster math: an
   * inline drawing sits with its bottom edge on the text baseline, so an
   * ink-trimmed image degrades to a natural baseline placement in viewers
   * that ignore `w:position` run shifts. Default: keep the captured line
   * box (byte-identical output for the ODT exporter). */
  trimToInk?: boolean;

  /** Text color for the captured glyphs (KaTeX inherits it). Chart labels
   * need theme-colored math; document math leaves this unset and gets the
   * capture host's default (black — the neutral-document contract). */
  color?: string;

  /** Scale the capture so the bitmap's ink matches the live `.katex` DOM
   * box — WebKit's real layout. html2canvas-pro draws text from canvas
   * metrics whose advances drift from the DOM layout, inflating KaTeX's
   * tight spans (the typeset PDF's math rendered ~15%+ over the viewer);
   * this pins displayed size to the viewer. The ODT/DOCX raster paths
   * leave this off: their size calibration (`bodyPt × 4/3 ÷ 1.21`) was
   * tuned against the current capture and would shift every formula. */
  matchDomInk?: boolean;

  // Directive-based KaTeX options (affect rendering output).
  /** Display-math alignment. `left`/`right` change the bitmap (the
   * formula's position inside the page-like display box is baked in);
   * `fleqn` is an alias for `left` (see `resolveMathAlign`). */
  align?: MathAlign;
  leqno?: boolean;
  fleqn?: boolean;
  fontsize?: number;
}

/**
 * Measure the visual bounds of a rendered KaTeX formula, including
 * any content that overflows the target's CSS border box.
 *
 * Strategy:
 * 1. Start with the target's own `getBoundingClientRect()` so the
 *    page-like layout box and an automatic tag at its right edge
 *    remain part of the initial layout bounds.
 * 2. Walk every descendant of `.katex-html`, calling `getClientRects()`
 *    and unioning every non-empty rectangle. Use descendant rectangles
 *    rather than the `.katex-html` rectangle itself, because
 *    `.katex-html` is a block whose rectangle is the fixed layout
 *    width, not the formula's ink bounds.
 * 3. Skip `display:none` and `visibility:hidden` nodes. Restrict the
 *    walk to `.katex-html` so the hidden `.katex-mathml` tree cannot
 *    enlarge the bounds. Include `.tag` descendants and SVG viewport
 *    rectangles, but not the clipped SVG descendants themselves.
 * 4. Walk visible text nodes under `.katex-html`, create a `Range`
 *    for each, and union its non-empty `getClientRects()` as a
 *    supplement. Apply the same visibility filtering.
 * 5. Normalize the union to coordinates relative to the target's
 *    rectangle and return `left`, `right`, `top`, `bottom` values.
 *
 * @param target - The wrapper element containing KaTeX HTML output.
 * @returns Bounds relative to the target's rect, preserving negative
 *   left overflow and right overflow independently.
 */
export function measureMathVisualBounds(target: HTMLElement): {
  left: number;
  right: number;
  top: number;
  bottom: number;
} {
  const targetRect = target.getBoundingClientRect();

  // Find the .katex-html descendant (the visible rendering tree).
  const katexHtml = target.querySelector(".katex-html") as HTMLElement | null;
  const searchRoot = katexHtml ?? target;

  // Keep the layout box in the union.  Apart from preserving a display
  // equation's page-width layout, this keeps an inline formula's line box
  // available when its positioned descendants report only their ink.
  let minLeft = targetRect.left;
  let maxRight = targetRect.right;
  let minTop = targetRect.top;
  let maxBottom = targetRect.bottom;

  function isVisible(el: Element): boolean {
    const view = el.ownerDocument.defaultView;
    if (!view) return true;
    try {
      const style = view.getComputedStyle(el);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        style.visibility !== "collapse"
      );
    } catch {
      // A detached or partially mocked DOM may not expose computed styles.
      return true;
    }
  }

  function unionRect(rect: DOMRect): void {
    // KaTeX uses zero-width .pstrut elements with a large vertical rect.
    // They establish layout, but have no paintable area and must not move
    // the capture region. Reject either non-positive axis, not just an
    // entirely empty rectangle.
    if (
      !(rect.width > 0 && rect.height > 0) ||
      !(rect.right > rect.left && rect.bottom > rect.top)
    ) {
      return;
    }
    if (rect.left < minLeft) minLeft = rect.left;
    if (rect.right > maxRight) maxRight = rect.right;
    if (rect.top < minTop) minTop = rect.top;
    if (rect.bottom > maxBottom) maxBottom = rect.bottom;
  }

  function hasHiddenAncestor(el: Element): boolean {
    let ancestor: Element | null = el;
    while (ancestor) {
      if (!isVisible(ancestor)) return true;
      if (ancestor === searchRoot) break;
      ancestor = ancestor.parentElement;
    }
    return false;
  }

  function isSvgElement(el: Element): boolean {
    return el.tagName.toLowerCase() === "svg";
  }

  function isInsideSvg(el: Element): boolean {
    return el.closest("svg") !== null;
  }

  function isLayoutOnly(el: Element): boolean {
    // `.vlist-s` is a 1px-font table spacer used by KaTeX to complete a
    // vertical-list table. It has a positive box but paints no formula ink.
    return el.closest(".vlist-s") !== null;
  }

  function unionElementRects(el: Element): void {
    const rects = el.getClientRects();
    for (let i = 0; i < rects.length; i++) {
      unionRect(rects[i]);
    }

    // SVG implementations normally expose the viewport through
    // getClientRects(), but the fallback also keeps the measurement useful
    // in webviews and test DOMs that only implement getBoundingClientRect().
    if (isSvgElement(el) && rects.length === 0) {
      unionRect(el.getBoundingClientRect());
    }
  }

  // Walk all descendants of the search root, unioning their client rects.
  // The walker and ranges must come from the node's own document — the
  // capture host can live in the raster sandbox iframe (Phase 4).
  const walker = searchRoot.ownerDocument.createTreeWalker(
    searchRoot,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  let node: Node | null = walker.currentNode;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (hasHiddenAncestor(el)) continue;
      if (isLayoutOnly(el)) continue;

      // The SVG viewport is the only reliable geometry for clipped KaTeX
      // symbols. Paths and <use> nodes can report their untransformed
      // viewBox dimensions (for example, 400000 units) and would inflate
      // the capture region far beyond what is actually visible.
      if (isInsideSvg(el) && !isSvgElement(el)) continue;

      unionElementRects(el);
    } else if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text;
      // Check visibility of parent element.
      const parent = textNode.parentElement;
      if (!parent) continue;
      if (
        hasHiddenAncestor(parent) ||
        isInsideSvg(parent) ||
        isLayoutOnly(parent)
      ) {
        continue;
      }

      // Create a Range for the text node and union its client rects.
      try {
        const range = searchRoot.ownerDocument.createRange();
        range.selectNodeContents(textNode);
        const rects = range.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          unionRect(rects[i]);
        }
      } catch {
        // Some environments may not support Range — skip.
      }
    }
  }

  // Normalize to target-relative coordinates.
  return {
    left: minLeft - targetRect.left,
    right: maxRight - targetRect.left,
    top: minTop - targetRect.top,
    bottom: maxBottom - targetRect.top,
  };
}

/**
 * Neutralize `preserveAspectRatio="xMinYMin"` on KaTeX's inline SVGs before
 * html2canvas-pro rasterizes them.
 *
 * html2canvas-pro captures inline `<svg>` by serializing it to a
 * `data:image/svg+xml` image; browsers rasterize such images at an
 * integer-rounded natural size. KaTeX's brace extender bars (`makeInner`
 * in KaTeX's delimiter.ts) and its small SVG overlays (`staticSvg` in
 * buildCommon.ts) use `preserveAspectRatio="xMinYMin"` — uniform scale,
 * anchored top-left. When integer viewport rounding skews the aspect
 * ratio relative to the viewBox, that anchor squeezes the artwork toward
 * the left edge, so the brace's vertical bars landed ~⅓ of their
 * thickness left of the ⎧⎨⎩ hook glyphs (which are canvas text and
 * unaffected). Rewriting the attribute to `none` makes the drawing fill
 * the rasterized viewport exactly, so rounding can only change sub-pixel
 * scale — never position.
 *
 * The rewrite is deliberately narrow: KaTeX renders several SVG families
 * where the box aspect intentionally differs from the viewBox (the
 * `\sqrt` radical, wide accents, 3-piece `\overbrace`/`\underbrace`
 * braces) and relies on `… slice` semantics plus CSS clipping wrappers.
 * Forcing `none` on those flattens their curves. Only the exact
 * `"xMinYMin"` value is rewritten — and in both of its uses KaTeX derives
 * the box and the viewBox from the same em dimensions, so `none` and
 * `xMinYMin` render identically outside rasterization.
 *
 * Applied through html2canvas-pro's `onclone` hook, so only the capture
 * clone is touched; the live DOM (viewer) is never modified.
 */
export function stabilizeSvgForRaster(root: Document | Element): void {
  for (const svg of root.querySelectorAll("svg")) {
    if (svg.getAttribute("preserveAspectRatio") === "xMinYMin") {
      svg.setAttribute("preserveAspectRatio", "none");
    }
  }
}

/* ──────────────────── raster timing instrumentation ──────────────────── */

/** Per-render stage timings (ms) for the raster-bench harness
 * (`testing/tools/raster-bench`) and export perf work. Nothing is measured
 * unless a sink is installed via {@link setMathRasterTimingSink}, so the
 * production path pays at most a few `performance.now()` calls. */
export interface MathRasterTimings {
  source: "renderMathToPng" | "captureElementToPng" | "renderMathToPngBatch";
  /** True when the capture ran in the raster sandbox iframe (Phase 4). */
  sandboxed?: boolean;
  /** `katex.renderToString` only. */
  katexRenderMs: number;
  /** Dynamic `html2canvas-pro` chunk import (one-time per session). */
  html2canvasLoadMs: number;
  /** KaTeX web-font wait (`document.fonts.load` + `fonts.ready`). */
  fontWaitMs: number;
  /** The two layout-settling animation frames. */
  rafSettleMs: number;
  /** Visual-bounds measurement + capture geometry + capture-root build. */
  measureMs: number;
  /** The `html2canvas(...)` call: whole-document clone + layout + paint. */
  html2canvasMs: number;
  /** The merged alpha pass (`analyzeCapture`) + the one crop copy +
   * `matchDomInk` rescale. */
  scansMs: number;
  /** PNG encode (`canvasToPng`). */
  encodeMs: number;
  /** Everything not covered above (host setup, wrapper DOM, validation). */
  otherMs: number;
  totalMs: number;
}

export type MathRasterTimingSink = (timings: MathRasterTimings) => void;

let rasterTimingSink: MathRasterTimingSink | null = null;

/** Install a sink that receives one record per rasterizing render.
 * Pass `null` to remove. Testing/perf instrumentation only. */
export function setMathRasterTimingSink(
  sink: MathRasterTimingSink | null,
): void {
  rasterTimingSink = sink;
}

function rasterNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/* ──────────────────── shared render/capture pipeline ─────────────────── */

/**
 * Host rules injected alongside the wrapper: the `--katex-font-scale`
 * multiplier and the tag-placement fixes (KaTeX CSS has no combined rule,
 * so the tag would overlap the formula when both options are active).
 * The `[data-align="right"]` rules mirror the viewer's
 * `.katex-block[data-align="right"]` rules in markdown.css — the capture
 * host lives outside `.viewer-content`, so they are restated here.
 * Shared by the single and batch capture paths.
 */
const CAPTURE_HOST_STYLE = `.katex { font-size: calc(1.21em * var(--katex-font-scale, 1)); }
.katex-display.fleqn.leqno > .katex > .katex-html > .tag { left: -2em; }
[data-align="right"] .katex-display > .katex { text-align: right; }
[data-align="right"] .katex-display:not(.leqno) > .katex > .katex-html > .tag { position: static; margin-left: 1em; }`;

/** Per-formula output of the option/KaTeX preparation stage — shared by
 * `renderMathToPng` and `renderMathToPngBatch` so both paths render and
 * lay out formulas identically (the batch-slice spike proved the batch
 * must reproduce the single path's geometry bit-for-bit). */
interface PreparedMathPng {
  opts: MathPngOptions;
  katexHtml: string;
  hasDisplayTag: boolean;
  /** Host width (CSS px) the wrapper must be laid out at. */
  captureLayoutWidth: number;
  /** Supersampling factor for the returned logical dimensions. */
  dimScale: number;
  /** The wrapper markup mounted into the capture host. */
  wrapperHtml: string;
  /** Time spent in `katex.renderToString` (timing sink bookkeeping). */
  katexRenderMs: number;
}

function prepareMathPng(opts: MathPngOptions): PreparedMathPng {
  const requestedScale = opts.resolution;
  if (!Number.isFinite(requestedScale) || requestedScale <= 0) {
    throw new Error(`renderMathToPng: invalid scale ${requestedScale}`);
  }

  const layoutWidth = opts.layoutWidthPx ?? MATH_HOST_WIDTH_PX;
  if (!Number.isFinite(layoutWidth) || layoutWidth <= 0) {
    throw new Error(`renderMathToPng: invalid layout width ${layoutWidth}`);
  }
  const dimScale =
    opts.targetFontSize != null && opts.targetFontSize > 0
      ? opts.targetFontSize / HOST_FONT_SIZE
      : 1;
  if (!Number.isFinite(dimScale) || dimScale <= 0) {
    throw new Error("renderMathToPng: invalid target font scale");
  }

  const katexRenderStart = rasterNow();
  // Alignment is baked into the capture (the formula's position inside the
  // page-like display box): display bitmaps span the layout width so the
  // equation tag lands at the page edge. `fleqn` is the alias for left.
  const align = resolveMathAlign({ align: opts.align, fleqn: opts.fleqn });
  const katexHtml = katex.renderToString(opts.tex, {
    output: "html",
    throwOnError: false,
    displayMode: opts.displayMode,
    leqno: opts.leqno,
    fleqn: align === "left",
  });
  const katexRenderMs = rasterNow() - katexRenderStart;
  const hasDisplayTag =
    opts.displayMode && /\bclass="[^"]*\btag\b/.test(katexHtml);

  // A tagged display image contains the page-like layout area as well as the
  // formula. When the logical dimensions are scaled to the target font,
  // render that area at the inverse width so the scaled image still occupies
  // the requested page width. This keeps automatic equation tags at the page
  // edge while the formula glyphs receive the target-font scaling. Untagged
  // display math keeps the smaller host capture; its centered formula does
  // not need page-edge whitespace.
  const captureLayoutWidth =
    opts.displayMode && hasDisplayTag ? layoutWidth / dimScale : layoutWidth;

  // KaTeX HTML output is a <span class="katex">…</span> (inline) or
  // <span class="katex-display">…</span> (display). Wrap it in a div
  // that mirrors the page-content layout: `display: block` for display
  // math (fills the host, anchors `.katex`'s `text-align: center` so
  // the formula centers within the captured PNG and `.tag { right: 0 }`
  // lands at the right edge of the page); `display: inline-block` for
  // inline math (shrink-wraps to the formula's natural width). Display
  // padding remains part of its block layout; inline math gets its safety
  // padding only from the outer capture root so the returned image retains
  // the line box without adding 40px to its logical height. KaTeX's strut
  // sits below the baseline via `vertical-align: -Xem`, fractions use
  // `.vlist` rows that can clip deep descenders, and
  // `getBoundingClientRect()` can under-report the actual rendered extent.
  // After capture we strip only the symmetric outer safety rows in
  // `cropTransparentBounds`.
  const wrapperStyle = opts.displayMode
    ? `display:block;padding:${BUFFER_PX}px 0;`
    : "display:inline-block;";
  // `data-align` drives the CAPTURE_HOST_STYLE alignment rules (display
  // math only — inline math shrink-wraps and is placed by its host text).
  const alignAttr = opts.displayMode ? ` data-align="${align}"` : "";
  const colorStyle = opts.color ? `color:${opts.color};` : "";
  const inlineBaselineProbe = opts.displayMode
    ? ""
    : '<span aria-hidden="true" style="display:inline-block;width:0;height:0;line-height:0;overflow:hidden;vertical-align:baseline;visibility:hidden;"></span>';

  return {
    opts,
    katexHtml,
    hasDisplayTag,
    captureLayoutWidth,
    dimScale,
    // The zero-size inline participant (inlineBaselineProbe) gives the
    // wrapper a stable baseline even when KaTeX's positioned descendants
    // have no useful line-box rectangle. It is hidden and has no area, so
    // it cannot affect visual-bounds scanning.
    wrapperHtml: `<div${alignAttr} style="${colorStyle}${wrapperStyle}">${inlineBaselineProbe}${katexHtml}</div>`,
    katexRenderMs,
  };
}

/** Measured capture geometry for one mounted wrapper — shared by the
 * single and batch capture paths. */
interface CaptureGeometry {
  captureCssW: number;
  captureCssH: number;
  effectiveScale: number;
  bitmapW: number;
  bitmapH: number;
  targetOffsetX: number;
  targetOffsetY: number;
  targetCssW: number;
}

function measureCaptureGeometry(
  target: HTMLElement,
  prepared: PreparedMathPng,
): CaptureGeometry {
  const opts = prepared.opts;
  // ── Measure visual bounds (including overflow) ──
  const bounds = measureMathVisualBounds(target);
  const targetRect = target.getBoundingClientRect();

  // The layout width is the target's CSS box width (page-like for display
  // math, shrink-wrapped for inline).
  if (
    !Number.isFinite(targetRect.width) ||
    !Number.isFinite(targetRect.height) ||
    targetRect.width <= 0 ||
    targetRect.height <= 0
  ) {
    throw new Error("renderMathToPng: invalid target geometry");
  }
  const layoutCssW = Math.max(1, Math.ceil(targetRect.width));
  const layoutCssH = Math.max(1, Math.ceil(targetRect.height));

  // The capture region must cover the complete visual bounds plus safety
  // padding. For display math, overflow can extend on both sides.
  const visualLeft = bounds.left;
  const visualRight = bounds.right;
  const visualTop = bounds.top;
  const visualBottom = bounds.bottom;

  if (
    !Number.isFinite(visualLeft) ||
    !Number.isFinite(visualRight) ||
    !Number.isFinite(visualTop) ||
    !Number.isFinite(visualBottom) ||
    visualRight <= visualLeft ||
    visualBottom <= visualTop
  ) {
    throw new Error("renderMathToPng: invalid visual bounds");
  }

  // Capture width covers the full visual extent. Inline math always gets
  // horizontal safety padding because it is cropped symmetrically later.
  // Display math only needs the padding when it actually overflows its
  // page-like layout box; ordinary display math must retain the exact
  // layout width so its centering and equation-tag position are unchanged.
  const displayOverflowsHorizontally =
    visualLeft < 0 || visualRight > layoutCssW;
  const hBuffer =
    !opts.displayMode || displayOverflowsHorizontally
      ? HORIZONTAL_BUFFER_PX
      : 0;
  const captureCssW = Math.max(
    layoutCssW,
    Math.ceil(visualRight - visualLeft + 2 * hBuffer),
  );
  const captureCssH = Math.max(
    layoutCssH,
    Math.ceil(visualBottom - visualTop + 2 * BUFFER_PX),
  );

  if (
    !Number.isFinite(captureCssW) ||
    !Number.isFinite(captureCssH) ||
    captureCssW <= 0 ||
    captureCssH <= 0
  ) {
    throw new Error("renderMathToPng: invalid capture geometry");
  }

  // ── Compute effective scale in one pass ──
  // The maximum safe scale ensures both bitmap axes fit the 4096px limit.
  const maxScaleByAxis = Math.min(
    MAX_MATH_RASTER_AXIS_PX / captureCssW,
    MAX_MATH_RASTER_AXIS_PX / captureCssH,
  );
  const effectiveScale = Math.min(opts.resolution, maxScaleByAxis);
  // Allow effectiveScale < 1: a formula wider than 4096 CSS px at 1x must
  // still be captured in full, at a lower bitmap density.
  if (!Number.isFinite(effectiveScale) || effectiveScale <= 0) {
    throw new Error("renderMathToPng: invalid effective raster scale");
  }

  // Bitmap dimensions from the capture region and effective scale.
  const bitmapW = Math.max(1, Math.round(captureCssW * effectiveScale));
  const bitmapH = Math.max(1, Math.round(captureCssH * effectiveScale));

  // Verify the bitmap fits the axis limit.
  if (
    !Number.isFinite(bitmapW) ||
    !Number.isFinite(bitmapH) ||
    bitmapW <= 0 ||
    bitmapH <= 0 ||
    bitmapW > MAX_MATH_RASTER_AXIS_PX ||
    bitmapH > MAX_MATH_RASTER_AXIS_PX
  ) {
    throw new Error(
      `renderMathToPng: bitmap ${bitmapW}×${bitmapH} exceeds ${MAX_MATH_RASTER_AXIS_PX}px axis limit`,
    );
  }

  return {
    captureCssW,
    captureCssH,
    effectiveScale,
    bitmapW,
    bitmapH,
    targetOffsetX: Math.max(0, -visualLeft + hBuffer),
    targetOffsetY: Math.max(0, -visualTop + BUFFER_PX),
    targetCssW: targetRect.width,
  };
}

/**
 * Build the expanded capture root and pin the target inside it. The single
 * path saves/restores the target's style and position around the capture;
 * batch wrappers are throwaway. `topCss` positions the root inside the
 * batch container (integer offsets — the batch-slice identity depends on
 * them).
 */
function buildCaptureRoot(
  target: HTMLElement,
  geom: CaptureGeometry,
  topCss = 0,
): HTMLElement {
  // Keep this root under the host. html2canvas clones the document and
  // relies on that ancestry to retain the host's 16px font and layout
  // inheritance; appending it directly to body changes KaTeX's metrics.
  const captureRoot = document.createElement("div");
  captureRoot.style.position = "absolute";
  captureRoot.style.left = "0";
  captureRoot.style.top = `${topCss}px`;
  captureRoot.style.overflow = "visible";
  captureRoot.style.width = `${geom.captureCssW}px`;
  captureRoot.style.height = `${geom.captureCssH}px`;

  // Position the target inside the capture root. Relative positioning keeps
  // its normal block/inline layout, while an explicit border-box width
  // prevents the wider root from changing display-math centering.
  target.style.position = "relative";
  target.style.boxSizing = "border-box";
  target.style.width = `${Math.max(0, geom.targetCssW)}px`;
  target.style.left = `${geom.targetOffsetX}px`;
  target.style.top = `${geom.targetOffsetY}px`;
  captureRoot.appendChild(target);
  return captureRoot;
}

/** A rect within the captured bitmap. */
interface CaptureRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CaptureAnalysis {
  /** `canvasHasContent` semantics against the canvas top-left pixel. */
  hasContent: boolean;
  /** The composed crop: vertical strip + optional ink trim + horizontal
   * symmetric crop (inline only), as one rect. */
  region: CaptureRegion;
  /** Painted-ink width (alpha > 8) within `region` — `matchDomInk`. */
  inkWidth: number;
}

/**
 * The single alpha-profile pass (Phase 3 of the raster path plan): one
 * `getImageData` read replacing the `canvasHasContent` scan and the scans
 * inside `cropTransparentBounds` (two-way) / `trimVerticalToInk` /
 * `canvasInkWidth`, plus the composed crop rect so the caller copies the
 * bitmap once instead of chaining up to three crops.
 *
 * Reproduces the legacy helpers' boundaries exactly — including the
 * per-stage background samples: each legacy helper sampled pixel (0,0) of
 * ITS input canvas, i.e. of the already-cropped bitmap, so the vertical
 * crop keys on the original top-left pixel while the trim and the
 * horizontal crop can key on pixels an earlier crop exposed. The exported
 * `cropTransparentBounds` / `trimVerticalToInk` stay as the pinned
 * reference semantics; the raster-bench A↔C read compares both pipelines
 * on real engine output.
 *
 * Exported for unit testing with synthetic pixel data — jsdom doesn't
 * implement `getImageData`, so the production path can't be exercised
 * end-to-end there. Returns null when pixel access is unavailable (the
 * legacy helpers treated that as "no crops, no content check").
 */
export function analyzeCapture(
  canvas: HTMLCanvasElement,
  opts: { displayMode?: boolean; trimToInk?: boolean; matchDomInk?: boolean },
  effectiveScale: number,
): CaptureAnalysis | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  } catch {
    return null;
  }
  const w = canvas.width;
  const h = canvas.height;
  const TOLERANCE = 4;
  const bgV: [number, number, number, number] = [
    data[0] ?? 0,
    data[1] ?? 0,
    data[2] ?? 0,
    data[3] ?? 0,
  ];
  const eqBg = (bg: [number, number, number, number], i: number): boolean =>
    Math.abs(data[i] - bg[0]) <= TOLERANCE &&
    Math.abs(data[i + 1] - bg[1]) <= TOLERANCE &&
    Math.abs(data[i + 2] - bg[2]) <= TOLERANCE &&
    Math.abs(data[i + 3] - bg[3]) <= TOLERANCE;

  // ── Sweep 1: content check + vertical-crop row profile (vs bgV) ──
  let hasContent = false;
  const rowContentV = new Uint8Array(h);
  for (let y = 0; y < h; y++) {
    const base = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (!eqBg(bgV, base + x * 4)) {
        hasContent = true;
        rowContentV[y] = 1;
        break;
      }
    }
  }

  // ── Vertical crop (strip symmetric safety buffer rows) ──
  let y0 = 0;
  let y1 = h;
  let firstRow = -1;
  let lastRow = -1;
  for (let y = 0; y < h && firstRow < 0; y++) {
    if (rowContentV[y]) firstRow = y;
  }
  for (let y = h - 1; y >= 0 && lastRow < 0; y--) {
    if (rowContentV[y]) lastRow = y;
  }
  if (firstRow >= 0 && lastRow >= firstRow) {
    const topEmpty = firstRow;
    const bottomEmpty = h - 1 - lastRow;
    const bufferPx = Math.max(0, Math.round(BUFFER_PX * effectiveScale));
    const strip = Math.min(topEmpty, bottomEmpty, bufferPx);
    if (strip > 0 && h - 2 * strip > 0) {
      y0 = strip;
      y1 = h - strip;
    }
  }

  // ── Optional ink trim (DOCX inline-math alignment) ──
  if (opts.trimToInk) {
    // The legacy trim sampled (0,0) of the vertically-cropped bitmap.
    const bgTrim: [number, number, number, number] = [
      data[y0 * w * 4] ?? 0,
      data[y0 * w * 4 + 1] ?? 0,
      data[y0 * w * 4 + 2] ?? 0,
      data[y0 * w * 4 + 3] ?? 0,
    ];
    let firstT = -1;
    let lastT = -1;
    for (let y = y0; y < y1 && firstT < 0; y++) {
      const base = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (!eqBg(bgTrim, base + x * 4)) {
          firstT = y;
          break;
        }
      }
    }
    for (let y = y1 - 1; y >= y0 && lastT < 0; y--) {
      const base = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (!eqBg(bgTrim, base + x * 4)) {
          lastT = y;
          break;
        }
      }
    }
    if (firstT >= 0 && lastT >= firstT) {
      const edgeGuardPx = Math.max(1, Math.round(2 * effectiveScale));
      const top = Math.max(y0, firstT - edgeGuardPx);
      const bottom = Math.min(y1, lastT + 1 + edgeGuardPx);
      if (!(top === y0 && bottom === y1) && bottom - top > 0) {
        y0 = top;
        y1 = bottom;
      }
    }
  }

  // ── Symmetric horizontal crop (inline math only) ──
  // Display math keeps its full page-width PNG so the formula centers
  // properly and equation tags land at the right page-edge.
  let x0 = 0;
  let x1 = w;
  if (!opts.displayMode) {
    // The legacy horizontal crop sampled (0,0) of ITS input — the bitmap
    // after the vertical crop and optional trim.
    const bgH: [number, number, number, number] = [
      data[y0 * w * 4] ?? 0,
      data[y0 * w * 4 + 1] ?? 0,
      data[y0 * w * 4 + 2] ?? 0,
      data[y0 * w * 4 + 3] ?? 0,
    ];
    let firstC = -1;
    let lastC = -1;
    for (let x = 0; x < w; x++) {
      for (let y = y0; y < y1; y++) {
        if (!eqBg(bgH, (y * w + x) * 4)) {
          if (firstC < 0) firstC = x;
          lastC = x;
          break;
        }
      }
    }
    if (firstC >= 0 && lastC >= firstC) {
      const edgeGuardPx = Math.max(1, Math.round(2 * effectiveScale));
      const bufferPx = Math.max(
        0,
        Math.round(HORIZONTAL_BUFFER_PX * effectiveScale),
      );
      const leftRemovable = Math.max(0, firstC - edgeGuardPx);
      const rightRemovable = Math.max(0, w - 1 - lastC - edgeGuardPx);
      const symmetricCrop = Math.min(
        Math.min(leftRemovable, bufferPx),
        Math.min(rightRemovable, bufferPx),
      );
      if (symmetricCrop > 0 && w - 2 * symmetricCrop > 0) {
        x0 = symmetricCrop;
        x1 = w - symmetricCrop;
      }
    }
  }

  // ── Ink width within the final region (`matchDomInk`) ──
  let inkWidth = 0;
  if (opts.matchDomInk) {
    let minX = -1;
    let maxX = -1;
    for (let x = x0; x < x1; x++) {
      for (let y = y0; y < y1; y++) {
        if (data[(y * w + x) * 4 + 3] > 8) {
          if (minX < 0) minX = x;
          maxX = x;
          break;
        }
      }
    }
    inkWidth = maxX >= minX ? maxX - minX + 1 : 0;
  }

  return {
    hasContent: data.length >= 4 ? hasContent : false,
    region: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
    inkWidth,
  };
}

/**
 * The capture checks + crop pipeline for one captured canvas — shared by
 * the single and batch paths. Returns the cropped canvas and its logical
 * CSS-px size (before target-font scaling).
 */
function cropMathCapture(
  canvas: HTMLCanvasElement,
  prepared: PreparedMathPng,
  geom: CaptureGeometry,
  katexEl: HTMLElement | null,
): { canvas: HTMLCanvasElement; cssW: number; cssH: number } {
  const opts = prepared.opts;
  // Verify the canvas covers the expected region. html2canvas normally
  // floors the scaled dimensions, so accept that final subpixel rounding
  // while rejecting a canvas that would silently omit formula pixels.
  const minimumBitmapW = Math.max(
    1,
    Math.floor(geom.captureCssW * geom.effectiveScale),
  );
  const minimumBitmapH = Math.max(
    1,
    Math.floor(geom.captureCssH * geom.effectiveScale),
  );
  if (
    canvas.width < minimumBitmapW ||
    canvas.height < minimumBitmapH ||
    canvas.width > MAX_MATH_RASTER_AXIS_PX ||
    canvas.height > MAX_MATH_RASTER_AXIS_PX
  ) {
    throw new Error(
      `renderMathToPng: incomplete canvas ${canvas.width}x${canvas.height} for ${geom.captureCssW}x${geom.captureCssH} at scale ${geom.effectiveScale}`,
    );
  }

  // A correctly sized but empty canvas is just as unusable as a truncated
  // one. Pixel access is best-effort because some webviews reject
  // getImageData; the analysis then returns null and the capture passes
  // through uncropped.
  const analysis = analyzeCapture(canvas, opts, geom.effectiveScale);
  if (analysis === null) {
    // No pixel access: the legacy pipeline no-op'd its crops here, and
    // `matchDomInk` failed the render when its ink scan could not run —
    // keep both behaviors.
    if (opts.matchDomInk) {
      throw new Error("renderMathToPng: no pixel access for matchDomInk");
    }
    return {
      canvas,
      cssW: canvas.width / geom.effectiveScale,
      cssH: canvas.height / geom.effectiveScale,
    };
  }
  if (!analysis.hasContent) {
    throw new Error("renderMathToPng: capture contains no rendered math");
  }

  // ── One crop in place of the legacy chain's up to three copies ──
  // Integer sub-rect copies are exact, so the composed region is
  // pixel-identical to cropping, trimming and cropping again.
  const { x, y, w, h } = analysis.region;
  let croppedCssW = w / geom.effectiveScale;
  let croppedCssH = h / geom.effectiveScale;
  let outCanvas = canvas;
  if (x !== 0 || y !== 0 || w !== canvas.width || h !== canvas.height) {
    const cropped = document.createElement("canvas");
    cropped.width = w;
    cropped.height = h;
    const croppedCtx = cropped.getContext("2d");
    if (croppedCtx) {
      croppedCtx.drawImage(canvas, x, y, w, h, 0, 0, w, h);
      outCanvas = cropped;
    }
    // No 2d context for the copy: keep the uncropped canvas and its full
    // logical size (the legacy helpers returned their input in that case).
    if (!croppedCtx) {
      croppedCssW = canvas.width / geom.effectiveScale;
      croppedCssH = canvas.height / geom.effectiveScale;
    }
  }

  // Pin the bitmap to the DOM's real layout when asked (see
  // `matchDomInk`): the capture host is genuine WebKit, so the `.katex`
  // box is the size the viewer would show. The scale is uniform — the
  // formula keeps its shape.
  if (opts.matchDomInk) {
    const domW = katexEl?.getBoundingClientRect().width ?? 0;
    const scale = computeDomMatchScale(
      domW,
      analysis.inkWidth,
      geom.effectiveScale,
    );
    if (scale !== 1) {
      outCanvas = rescaleCanvas(outCanvas, scale);
      croppedCssW *= scale;
      croppedCssH *= scale;
    }
  }

  return { canvas: outCanvas, cssW: croppedCssW, cssH: croppedCssH };
}

/** Encode one cropped capture and apply the supersampling scale: when
 * targetFontSize < HOST_FONT_SIZE, shrink the reported dimensions so the
 * consumer displays the image smaller while the bitmap retains the full
 * sharpness of the host render. */
async function encodeMathPng(
  cropped: { canvas: HTMLCanvasElement; cssW: number; cssH: number },
  dimScale: number,
): Promise<RenderedMathPng> {
  const png = await canvasToPng(cropped.canvas);
  return {
    png,
    widthPx: cropped.cssW * dimScale,
    heightPx: cropped.cssH * dimScale,
  };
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
  texOrOptions: string | MathPngOptions,
  displayMode?: boolean,
  scale?: number,
  targetFontSize?: number,
): Promise<RenderedMathPng> {
  // Support both the old positional signature and the new options object.
  const opts: MathPngOptions =
    typeof texOrOptions === "string"
      ? {
          tex: texOrOptions,
          displayMode: displayMode ?? false,
          resolution: scale ?? 1,
          targetFontSize,
        }
      : texOrOptions;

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
  const timingSink = rasterTimingSink;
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

  const timingSink = rasterTimingSink;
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

    // Mount + measure + move each wrapper into its capture root, one
    // formula in the host flow at a time (two inline wrappers must never
    // share a line box — that would change both layouts).
    const slots: Slot[] = [];
    const measureStart = timed ? rasterNow() : 0;
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      host.style.width = `${p.captureLayoutWidth}px`;
      const tmp = document.createElement("div");
      tmp.innerHTML = p.wrapperHtml;
      const wrapper = tmp.firstElementChild as HTMLElement;
      host.appendChild(wrapper);
      const fontsize = p.opts.fontsize ?? 1.0;
      if (fontsize !== 1.0) {
        wrapper.style.setProperty("--katex-font-scale", String(fontsize));
      }
      const geom = measureCaptureGeometry(wrapper, p);
      if (!Number.isInteger(geom.effectiveScale)) {
        wrapper.remove();
        singleIndices.push(i);
        continue;
      }
      const captureRoot = buildCaptureRoot(wrapper, geom);
      captureRoot.style.setProperty("counter-reset", "katexEqnNo mmlEqnNo");
      slots.push({
        index: i,
        prepared: p,
        geom,
        captureRoot,
        katexEl: wrapper.querySelector(".katex"),
        offsetCss: 0,
      });
    }
    if (timed) measureMs = rasterNow() - measureStart;

    // One layout settle for the whole batch — the per-formula settles of
    // the single path are amortized here.
    const rafSettleStart = timed ? rasterNow() : 0;
    if (typeof requestAnimationFrame !== "undefined") {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }
    if (timed) rafSettleMs = rasterNow() - rafSettleStart;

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

/**
 * Uniform scale making the bitmap's ink match the DOM box (both sides of
 * the ratio in bitmap px). Exported for tests; 1 when either side is
 * unmeasurable (never scale blindly).
 */
export function computeDomMatchScale(
  domWidthPx: number,
  inkWidthBitmapPx: number,
  effectiveScale: number,
): number {
  if (!(domWidthPx > 0) || !(inkWidthBitmapPx > 0) || !(effectiveScale > 0)) {
    return 1;
  }
  const scale = (domWidthPx * effectiveScale) / inkWidthBitmapPx;
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  // Pathological inputs leave the capture untouched rather than mangle it.
  return Math.min(2, Math.max(0.5, scale));
}

function rescaleCanvas(
  source: HTMLCanvasElement,
  scale: number,
): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(source.width * scale));
  out.height = Math.max(1, Math.round(source.height * scale));
  const ctx = out.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(source, 0, 0, out.width, out.height);
  }
  return out;
}

/* ──────────────────── capture environment (raster sandbox) ──────────── */

/**
 * Phase 4 of the raster path plan: formula captures run inside a hidden
 * same-origin iframe whose document contains only the app's stylesheet
 * text and the capture host. html2canvas clones the target's owner
 * document, so the clone cost becomes constant instead of scaling with
 * the app DOM (Phase 0 in testing/tools/raster-bench/RESULTS.md measured
 * the per-formula clone growing ~4× with a padded document).
 *
 * Pixel identity with the body-host path is the bar: the sandbox
 * reproduces the app's full style environment (every accessible
 * stylesheet's cssText, refreshed per capture — custom themes can change
 * between exports), loads the KaTeX faces in its own document, and must
 * pass a self-test capture before first use. Any failure disables the
 * sandbox for the session and every render falls back to the body host,
 * unchanged.
 *
 * **Spike verdict (Phase 4, testing/tools/raster-bench/RESULTS.md): off
 * by default.** Mechanically the sandbox is sound — html2canvas + iframe
 * targets + per-document font loading verified on WebKitGTK and Blink —
 * and its captures are ink-identical to the body host, but NOT
 * bit-identical: 3 of 20 corpus formulas (extensible-glyph families —
 * braces, `\ce` arrows) came out with transparent crop margins shifted by
 * up to 5 CSS px while the live layout and the painted ink were
 * pixel-identical (the per-element layout diff is empty). The cause sits
 * in html2canvas's clone/paint pipeline positioning content slightly
 * differently across document contexts. Per the plan's gate ("if it
 * fails, keep the body host") the sandbox stays off until that is
 * understood; `setMathRasterSandboxEnabled(true)` opts back in for
 * experiments. A prerequisite gotcha, fixed and worth keeping: replacing
 * a stylesheet's text re-creates its `@font-face` registrations as fresh
 * `FontFace` objects (loaded state reset), so the stylesheet refresh
 * below only writes on change and invalidates the font memo when it does.
 */
const RASTER_SANDBOX_DEFAULT_ENABLED = false;

interface RasterSandbox {
  iframe: HTMLIFrameElement;
  doc: Document;
  style: HTMLStyleElement;
  /** The stylesheet text currently installed (see documentCssText). */
  lastCss: string;
}

let rasterSandbox: RasterSandbox | null = null;
let rasterSandboxDisabled = !RASTER_SANDBOX_DEFAULT_ENABLED;

/** Test/harness hook: `false` forces the body-host path (and forgets a
 * created sandbox); `true` re-enables the automatic sandbox. */
export function setMathRasterSandboxEnabled(enabled: boolean): void {
  rasterSandboxDisabled = !enabled;
  if (rasterSandbox) {
    rasterSandbox.iframe.remove();
    rasterSandbox = null;
  }
}

/** Every accessible stylesheet's text — the sandbox must reproduce the
 * app's style environment exactly for bit-identical captures (KaTeX
 * layout can depend on global and inherited rules). Not cached: custom
 * themes can change between captures. */
function documentCssText(): string {
  let css = "";
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      // The capture host injects its own `<style>` inside
      // `#katex-raster-host`; it exists only while a render is mounted and
      // must not fingerprint the capture environment (it would flip the
      // cache key between lookup and store).
      const owner = (sheet as CSSStyleSheet).ownerNode as Element | null;
      if (owner?.closest?.("#katex-raster-host")) continue;
      try {
        css += `${Array.from(sheet.cssRules)
          .map((rule) => rule.cssText)
          .join("\n")}\n`;
      } catch {
        // Cross-origin sheet — skip (same caveat as katexCssText).
      }
    }
  } catch {
    // No CSSOM — the sandbox self-test decides whether that is usable.
  }
  return css;
}

function createRasterSandbox(): RasterSandbox | null {
  if (typeof document === "undefined" || !document.body) return null;
  try {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute("tabindex", "-1");
    // Off-screen but rendered — the iframe's document must lay out.
    iframe.style.cssText =
      "position:fixed;left:-99999px;top:0;width:1024px;height:1024px;" +
      "border:0;pointer-events:none;";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    if (!doc?.head || !doc.body) {
      iframe.remove();
      return null;
    }
    const style = doc.createElement("style");
    const css = documentCssText();
    style.textContent = css;
    doc.head.appendChild(style);
    return { iframe, doc, style, lastCss: css };
  } catch {
    return null;
  }
}

/**
 * Self-test before first real use: mount a tiny KaTeX probe in the
 * sandbox and run a full html2canvas capture of it. This is exactly the
 * failure the spike was gated on (html2canvas-pro + iframe targets,
 * per-document font loading) — a browser that cannot do it falls back to
 * the body host for the whole session.
 */
async function verifyRasterSandbox(sandbox: RasterSandbox): Promise<boolean> {
  try {
    const host = ensureHost(MATH_HOST_WIDTH_PX, sandbox.doc);
    if (!host) return false;
    host.innerHTML = `<div style="display:inline-block;"><span class="katex">x</span></div>`;
    await ensureMathFontsLoaded(sandbox.doc);
    if (typeof requestAnimationFrame !== "undefined") {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }
    const target = host.firstElementChild as HTMLElement | null;
    if (!target) return false;
    // Layout gate first (fail closed: a sandbox document that does not
    // lay out must never serve captures), then the probe capture: a
    // browser whose html2canvas cannot paint an iframe target yields an
    // empty or failed capture here, and the caller falls back to the
    // body host.
    const rect = target.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return false;
    const html2canvas = (await import("html2canvas-pro")).default;
    const canvas = await html2canvas(target, {
      backgroundColor: null,
      scale: 1,
      logging: false,
      onclone: (doc: Document) => stabilizeSvgForRaster(doc),
    });
    host.innerHTML = "";
    return canvas.width > 0 && canvas.height > 0;
  } catch {
    return false;
  }
}

interface CaptureEnv {
  doc: Document;
  sandboxed: boolean;
}

async function ensureCaptureEnvironment(): Promise<CaptureEnv | null> {
  if (typeof document === "undefined") return null;
  if (!rasterSandboxDisabled) {
    if (!rasterSandbox) {
      const sandbox = createRasterSandbox();
      if (sandbox && (await verifyRasterSandbox(sandbox))) {
        rasterSandbox = sandbox;
      } else {
        sandbox?.iframe.remove();
        // Session-wide fallback: the body host is the proven path.
        rasterSandboxDisabled = true;
        console.warn(
          "math raster: sandbox unavailable, using the body-host path",
        );
      }
    }
    if (rasterSandbox) {
      // Live stylesheet text per capture — see documentCssText. Refresh
      // only when it actually changed: re-assigning the text re-creates
      // the @font-face registrations (fresh `FontFace` objects with their
      // loaded state reset), which would invalidate loaded fonts behind
      // the ensureMathFontsLoaded memo's back and make captures race the
      // font swap.
      const css = documentCssText();
      if (css !== rasterSandbox.lastCss) {
        rasterSandbox.style.textContent = css;
        rasterSandbox.lastCss = css;
        invalidateMathFontsLoaded(rasterSandbox.doc);
      }
      return { doc: rasterSandbox.doc, sandboxed: true };
    }
  }
  return { doc: document, sandboxed: false };
}

/**
 * The off-screen container into which KaTeX HTML is mounted before
 * html2canvas captures it. Width is pinned to a value matching the
 * typical ODT page-content area (≈ 600 px, i.e. A4 with 1 in margins)
 * so `.katex-display` (which is `display: block` and fills its
 * parent) anchors to a stable, page-like width. That anchors the
 * formula's `text-align: center` so the formula centers within the
 * captured PNG, and places `.tag { right: 0 }` at the right edge of
 * the page instead of the right edge of the formula. Inline math is
 * unaffected because its wrapper inside the host is `display:
 * inline-block` and shrink-wraps to the formula's natural width.
 */
function ensureHost(layoutWidth: number, doc: Document): HTMLElement | null {
  if (typeof document === "undefined") return null;
  let host = doc.getElementById("katex-raster-host") as HTMLElement | null;
  if (host) {
    host.style.width = `${layoutWidth}px`;
    return host;
  }
  host = doc.createElement("div");
  host.id = "katex-raster-host";
  host.setAttribute("aria-hidden", "true");
  // Off-screen but rendered (so html2canvas sees the laid-out pixels).
  host.style.position = "fixed";
  host.style.left = "-99999px";
  host.style.top = "0";
  host.style.pointerEvents = "none";
  host.style.zIndex = "-1";
  // Pin KaTeX's `font: 1.21em KaTeX_Main` to a predictable 16 px
  // host, and neutralize any inherited `line-height` so the layout box
  // doesn't include leading that html2canvas then clips.
  host.style.fontSize = "16px";
  host.style.lineHeight = "normal";
  // KaTeX numbers align/eqnarray rows with the CSS counter `katexEqnNo`
  // (katex.css resets it on `body`), which made raster numbering inherit
  // every formula the live document had already painted — two exports of
  // the same formula gave different numbers. Reset the counter on the
  // capture host so each captured formula numbers standalone (the body
  // reset's semantics for a single numbered environment).
  host.style.setProperty("counter-reset", "katexEqnNo mmlEqnNo");
  // Force pure-black text so the rasterized formula isn't tinted by
  // the app theme's --text-primary (dark-gray in light mode).
  host.style.color = "#000";
  // Anchor `.katex-display`'s parent-width layout (see host docstring).
  host.style.width = `${layoutWidth}px`;
  doc.body.appendChild(host);
  return host;
}

/** Width of the off-screen KaTeX capture host, in CSS px. Matches the
 * typical ODT page-content area (A4 with 1 in margins → ~6.27 in) so a
 * display-math rasterization produces a PNG that, at 96 DPI, fits the
 * page-content column. The captured PNG width drives the ODT image
 * width (via `widthPx / 96`), so the host width directly determines
 * the on-page formula/tag layout. */
export const MATH_HOST_WIDTH_PX = 600;

async function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  if (typeof canvas.toBlob === "function") {
    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png"),
    );
    if (blob && blob.size > 0) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
  if (typeof canvas.toDataURL === "function") {
    const dataUrl = canvas.toDataURL("image/png");
    const comma = dataUrl.indexOf(",");
    if (comma >= 0) {
      const bytes = base64ToBytes(dataUrl.slice(comma + 1));
      if (bytes.length > 0) return bytes;
    }
  }
  throw new Error("renderMathToPng: PNG encoding returned no data");
}

/** PNG bitmap plus the element's logical CSS-px size (see
 * `RenderedMathPng.widthPx`: the bitmap may have more pixels — that only
 * affects sharpness, not display size). `widthPx`/`heightPx` are the
 * capture window's size — the element's box grown by the overflow buffer
 * (see `CAPTURE_OVERFLOW_BUFFER_PX`) — and `offsetX`/`offsetY` say where
 * the element's border-box origin sits inside that window (negative: the
 * window starts above/left of the box). A consumer that must reproduce the
 * element's exact layout box displays the bitmap at `widthPx`×`heightPx`
 * and maps it back with margins `offsetX`/`offsetY` on the top/left and
 * `boxW - offsetX - widthPx` / `boxH - offsetY - heightPx` on the
 * bottom/right. */
export interface CapturedElementPng {
  png: Uint8Array;
  widthPx: number;
  heightPx: number;
  /** Element box origin inside the bitmap, in CSS px (≤ 0). */
  offsetX: number;
  /** Element box origin inside the bitmap, in CSS px (≤ 0). */
  offsetY: number;
}

/**
 * Ensure the KaTeX web fonts are loaded before measuring or rasterizing
 * formula markup. The faces load lazily — only when text first uses them —
 * so a capture taken right after a render races the swap: html2canvas paints
 * fallback serif glyphs at the fallback metrics while KaTeX's spans keep
 * their (different) positions, which renders formulas with oversized,
 * overlapping characters, and the measured box is the fallback box. Await
 * this before any measurement or capture of KaTeX output.
 *
 * The load is one-time per session: the KaTeX faces are registered once
 * (the woff2 stylesheet is static) and never change afterwards, so every
 * later call resolves from the memo (Phase 1 of the raster-path plan —
 * the per-capture font wait was pure overhead). The memo is keyed on the
 * `FontFaceSet` instance, so each document (the app and the raster
 * sandbox iframe — Phase 4) loads its own faces exactly once. The one
 * case not memoized is a scan that finds no KaTeX face at all (stylesheet
 * not registered yet): a later call rescans then.
 */
const mathFontsReady = new WeakMap<object, Promise<void>>();

/** Drop the memo for one document's font set — required whenever its
 * @font-face registrations are replaced (a stylesheet text refresh
 * creates fresh `FontFace` objects whose loaded state starts over). */
function invalidateMathFontsLoaded(doc: Document): void {
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts) mathFontsReady.delete(fonts);
}

export function ensureMathFontsLoaded(doc?: Document): Promise<void> {
  const targetDoc = doc ?? (typeof document !== "undefined" ? document : null);
  if (!targetDoc) return Promise.resolve();
  const fonts = (targetDoc as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts || typeof fonts.forEach !== "function") return Promise.resolve();
  const cached = mathFontsReady.get(fonts);
  if (cached) return cached;
  const loads: Promise<unknown>[] = [];
  let sawKaTeXFace = false;
  fonts.forEach((face) => {
    if (/KaTeX/.test(face.family)) {
      sawKaTeXFace = true;
      loads.push(Promise.resolve(face.load()).catch(() => undefined));
    }
  });
  const settle = Promise.all(loads)
    .then(() => fonts.ready)
    .catch(() => {
      // Capture fidelity only — never fail a render over font loading.
    })
    .then(() => undefined);
  if (sawKaTeXFace) {
    mathFontsReady.set(fonts, settle);
  }
  return settle;
}

/**
 * Capture an already-laid-out element (e.g. a KaTeX formula inside a
 * Mermaid label) as a PNG via `html2canvas-pro`, preserving exactly what the
 * app renders for it. The element stays in place — html2canvas clones the
 * document to paint, so nothing in the live DOM is disturbed.
 *
 * Used by the Mermaid label passes (`$lib/extensions/mermaid/math-labels.ts`
 * in the viewer and `fo-labels.ts` in export SVGs) to stand KaTeX label
 * math in as rasterized images.
 *
 * @param el - The live element to capture.
 * @param scale - Pixel-scale multiplier (sharpness only; the returned
 *   `widthPx`/`heightPx` stay in CSS px).
 * @throws When the DOM or the capture is unavailable — callers degrade to
 *   plain-text labels.
 */
export async function captureElementToPng(
  el: HTMLElement,
  scale = 2,
): Promise<CapturedElementPng> {
  if (typeof document === "undefined") {
    throw new Error("captureElementToPng: no DOM available");
  }
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error(`captureElementToPng: invalid scale ${scale}`);
  }
  const timingSink = rasterTimingSink;
  const timed = timingSink !== null;
  const totalStart = rasterNow();
  let html2canvasLoadMs = 0;
  let fontWaitMs = 0;
  let html2canvasMs = 0;
  let encodeMs = 0;
  // The box measured below and the glyphs painted by html2canvas must come
  // from the same font state (see ensureMathFontsLoaded).
  const fontWaitStart = timed ? rasterNow() : 0;
  await ensureMathFontsLoaded();
  if (timed) fontWaitMs = rasterNow() - fontWaitStart;
  const rect = el.getBoundingClientRect();
  if (
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    throw new Error("captureElementToPng: element has no layout");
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
  // The capture window is the element's box grown by the overflow buffer on
  // every side (see CAPTURE_OVERFLOW_BUFFER_PX): an element-bounds capture
  // slices formula ink that paints outside the CSS box. html2canvas's
  // `x`/`y` are offsets relative to the element's box origin and
  // `width`/`height` replace the default element-bounds region, so the
  // window grows without touching the live DOM. The integer box keeps the
  // bitmap ↔ CSS-px mapping exact at every `scale`.
  const buffer = CAPTURE_OVERFLOW_BUFFER_PX;
  const widthPx = Math.ceil(rect.width) + 2 * buffer;
  const heightPx = Math.ceil(rect.height) + 2 * buffer;
  const html2canvasStart = timed ? rasterNow() : 0;
  const canvas: HTMLCanvasElement = await html2canvas(el, {
    backgroundColor: null,
    scale,
    logging: false,
    x: -buffer,
    y: -buffer,
    width: widthPx,
    height: heightPx,
    // The clone must see the live page's KaTeX styles and web fonts before
    // it lays the content out (see syncCaptureEnvironment): html2canvas
    // sizes its canvas from the *clone's* layout, so a clone without
    // KaTeX's `font: 1.21em` produces an undersized bitmap that displays
    // stretched at the measured size — formulas came out with oversized,
    // overlapping characters. The sync makes clone and live layout agree,
    // so the window above sits where the live box sits.
    onclone: async (doc: Document) => {
      stabilizeSvgForRaster(doc);
      await syncCaptureEnvironment(doc);
    },
  });
  if (timed) html2canvasMs = rasterNow() - html2canvasStart;
  const encodeStart = timed ? rasterNow() : 0;
  const png = await canvasToPng(canvas);
  if (timed) encodeMs = rasterNow() - encodeStart;
  if (timed && timingSink) {
    const totalMs = rasterNow() - totalStart;
    timingSink({
      source: "captureElementToPng",
      katexRenderMs: 0,
      html2canvasLoadMs,
      fontWaitMs,
      rafSettleMs: 0,
      measureMs: 0,
      html2canvasMs,
      scansMs: 0,
      encodeMs,
      otherMs: Math.max(
        0,
        totalMs - (html2canvasLoadMs + fontWaitMs + html2canvasMs + encodeMs),
      ),
      totalMs,
    });
  }
  return {
    png,
    widthPx,
    heightPx,
    offsetX: -buffer,
    offsetY: -buffer,
  };
}

/**
 * Give html2canvas's clone the style and font environment the live document
 * has, before it lays the content out. The clone copies `<style>`/`<link>`
 * elements but never waits for stylesheets: when KaTeX's CSS arrives late
 * (an external `<link>`), the clone measures formulas without `.katex`'s
 * `font: 1.21em` — 1/1.21 of their real box — and without the KaTeX faces,
 * so the capture is undersized and painted with fallback glyphs. The
 * `<style>` injected here is synchronous, and the faces are then loaded
 * before html2canvas continues (its `onclone` is awaited).
 */
async function syncCaptureEnvironment(doc: Document): Promise<void> {
  try {
    const css = katexCssText();
    if (css && doc.head) {
      const style = doc.createElement("style");
      style.textContent = css;
      doc.head.appendChild(style);
    }
    const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts && typeof fonts.forEach === "function") {
      const loads: Promise<unknown>[] = [];
      fonts.forEach((face) => {
        loads.push(Promise.resolve(face.load()).catch(() => undefined));
      });
      await Promise.all(loads);
      await fonts.ready;
    }
  } catch {
    // Capture fidelity only — never fail a render over the clone setup.
  }
}

/**
 * The live document's KaTeX stylesheets as inline CSS text (cached: the
 * rules are static). Only KaTeX sheets are copied — that is what formula
 * layout needs beyond the element's own inline styles.
 */
let cachedKatexCss: string | null = null;
function katexCssText(): string {
  if (cachedKatexCss !== null) return cachedKatexCss;
  let css = "";
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        const text = Array.from(sheet.cssRules)
          .map((rule) => rule.cssText)
          .join("\n");
        if (/\.katex|KaTeX_/.test(text)) css += `${text}\n`;
      } catch {
        // Cross-origin sheet — skip.
      }
    }
  } catch {
    // No CSSOM — the clone falls back to the copied elements.
  }
  if (css) cachedKatexCss = css;
  return css;
}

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
