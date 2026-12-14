/**
 * Page chrome CSS for standalone exported HTML documents (HTML and
 * HTML-bundle exporters share it so the two can't drift).
 *
 * The rule block is emitted AFTER the inlined stylesheets on purpose: the
 * inlined CSS carries `src/app.css`'s global `* { margin: 0; padding: 0 }`
 * reset, which kills the browser's default body margin and would otherwise
 * beat any earlier padding declaration. Source order wins.
 *
 * The padding lives on <body>, not on `.viewer-content`:
 *   - `* { box-sizing: border-box }` would shrink `.viewer-content`'s 800px
 *     text column (and re-flow diagrams/tables sized against it) if the
 *     padding sat there;
 *   - body padding keeps the theme background bleeding edge-to-edge
 *     (backgrounds paint under padding), matching the app's look.
 * Horizontal padding mirrors the in-app gutter (`.viewer-container`
 * `padding: 16px` in Viewer.svelte); vertical is doubled so a shared page
 * doesn't start flush at the window edge.
 */

/** Vertical page padding for exported documents. */
export const PAGE_PADDING_VERTICAL = "32px";

/** Horizontal page padding for exported documents (in-app gutter parity). */
export const PAGE_PADDING_HORIZONTAL = "16px";

function isTransparent(color: string): boolean {
  return (
    !color ||
    color === "transparent" ||
    color === "rgba(0, 0, 0, 0)" ||
    color === "rgba(0,0,0,0)"
  );
}

/**
 * Resolve the viewer-content background so the exported HTML can apply it
 * to <body>, making the content background bleed edge-to-edge. Falls back
 * to the body background, then white.
 */
export function resolveViewerBackground(): string {
  if (typeof document === "undefined") return "";
  const viewerEl = document.getElementById("viewer-content");
  if (viewerEl) {
    const cs = getComputedStyle(viewerEl);
    if (!isTransparent(cs.backgroundColor)) return cs.backgroundColor;
  }
  const bodyColor = getComputedStyle(document.body).backgroundColor;
  return isTransparent(bodyColor) ? "#ffffff" : bodyColor;
}

/**
 * Build the page-chrome rule block appended after the inlined CSS.
 * `viewerBg` is the resolved viewer-content background (see
 * `resolveViewerBackground`); when empty, the background rule is omitted.
 */
export function exportPageChromeCss(viewerBg: string): string {
  const bgCss = viewerBg
    ? `\nhtml, body { height: auto; background: ${viewerBg}; }`
    : "";
  return `${bgCss}
body { padding: ${PAGE_PADDING_VERTICAL} ${PAGE_PADDING_HORIZONTAL}; }
/* Printing from a browser adds its own page margins — don't stack ours. */
@media print { body { padding: 0; } }`;
}
