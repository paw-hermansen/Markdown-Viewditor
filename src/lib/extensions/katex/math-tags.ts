/**
 * Display-math equation-number ("tag") markup helpers — the one place that
 * knows how KaTeX lays a display number out in its HTML.
 *
 * KaTeX always emits the `.tag` span as the LAST child of `.katex-html`
 * (it is positioned by CSS, so DOM order never mattered upstream). The
 * app's tag-space contract (markdown.css "Display-math equation-number
 * space contract") lets the number join the formula's line box, where DOM
 * order does matter: a `leqno` number must flow BEFORE the formula.
 * {@link reorderLeqnoTag} moves it there; {@link annotateMathTag} stamps
 * the number's side on the `<p class="katex-block">` wrapper so the CSS and
 * `math-tag-fit.ts` can reserve number space without `:has()` (unavailable
 * on the older WebKit the app supports).
 *
 * Both are pure string transforms on KaTeX's serialized output — they run
 * AFTER `katex.renderToString` (outside the render cache) in the viewer's
 * math renderers and in the export raster capture, so screen and captured
 * pixels share exactly one implementation.
 */

/** KaTeX emits exactly one `.tag` span for a numbered display. */
const MATH_TAG_RE = /\bclass="[^"]*\btag\b/;

/** The `leqno` class on `.katex-display` puts the number on the left. */
const LEQNO_DISPLAY_RE = /class="katex-display[^"]*\bleqno\b/;

/**
 * A display that spans lines (`\\` outside an environment): the break is
 * inline-flow structure (`.mspace.newline`), which a flex row would
 * collapse. The tag stamp marks these so the CSS falls back to the plain
 * static placement instead of the flex-pinned one.
 */
const MATH_NEWLINE_RE = /\bclass="[^"]*\bnewline\b/;

const KATEX_HTML_OPEN = '<span class="katex-html"';
const TAG_OPEN = '<span class="tag">';
// Tolerates other attribute injections before `class` (e.g. `data-line`
// from injectDataLine) — the stamp must work whatever wrapper order runs.
const BLOCK_OPEN_RE = /<p [^>]*class="katex-block"[^>]*>/;

/** Whether this rendered math HTML carries an equation number. */
export function hasDisplayTag(html: string): boolean {
  return MATH_TAG_RE.test(html);
}

/** Whether this rendered math HTML spans multiple lines. */
export function hasMathNewline(html: string): boolean {
  return MATH_NEWLINE_RE.test(html);
}

/** Which side the equation number sits on, or null when there is none. */
export function mathTagSide(html: string): "left" | "right" | null {
  if (!hasDisplayTag(html)) return null;
  return LEQNO_DISPLAY_RE.test(html) ? "left" : "right";
}

/** End offset (exclusive) of the `<span>` element starting at `start`. */
function spanEnd(html: string, start: number): number {
  const token = /<span(?=[\s>])|<\/span>/g;
  token.lastIndex = start;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = token.exec(html)) !== null) {
    depth += match[0] === "</span>" ? -1 : 1;
    if (depth === 0) return token.lastIndex;
  }
  return -1;
}

/**
 * Move a `leqno` display's `.tag` span to the front of `.katex-html`, so a
 * left-side number that joins the line box flows before the formula. No-op
 * on everything else (inline math, untagged displays, non-`leqno` numbers,
 * already-reordered output — idempotent).
 */
export function reorderLeqnoTag(html: string): string {
  if (!LEQNO_DISPLAY_RE.test(html)) return html;
  const htmlAt = html.indexOf(KATEX_HTML_OPEN);
  if (htmlAt < 0) return html;
  const openEnd = html.indexOf(">", htmlAt);
  if (openEnd < 0) return html;
  const tagAt = html.indexOf(TAG_OPEN, openEnd);
  if (tagAt < 0) return html;
  // Already the first child — leave the markup byte-identical.
  if (html.slice(openEnd + 1, tagAt).trim() === "") return html;
  const end = spanEnd(html, tagAt);
  if (end < 0) return html;
  const tag = html.slice(tagAt, end);
  return (
    html.slice(0, openEnd + 1) +
    tag +
    html.slice(openEnd + 1, tagAt) +
    html.slice(end)
  );
}

/**
 * Stamp `data-tag="left|right"` on the leading `<p class="katex-block">`
 * wrapper when the math carries an equation number, plus a
 * `data-tag-multiline` marker when the display spans lines (see
 * {@link hasMathNewline}). The attribute is what the CSS reserves number
 * space from (and what math-tag-fit.ts iterates); untagged math keeps
 * pristine markup. Idempotent.
 */
export function annotateMathTag(html: string): string {
  const side = mathTagSide(html);
  if (side === null) return html;
  const multiline = hasMathNewline(html) ? " data-tag-multiline" : "";
  return html.replace(BLOCK_OPEN_RE, (open) =>
    /\bdata-tag\s*=/.test(open)
      ? open
      : `${open.slice(0, -1)} data-tag="${side}"${multiline}>`,
  );
}

/** The shared post-render pass: reorder, then annotate. Idempotent. */
export function finalizeMathHtml(html: string): string {
  return annotateMathTag(reorderLeqnoTag(html));
}
