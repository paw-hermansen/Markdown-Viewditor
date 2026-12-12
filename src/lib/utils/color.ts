/**
 * CSS color math and the viewer's page-background resolution.
 *
 * Dependency-free (no stores, no exporters) so it is importable from the
 * entry bundle (`+page.svelte` pre-print dialog) as well as the lazy
 * export chunk. The page-fill resolution order is the shared contract of
 * `typst/theme.ts#sampleTheme` and the dark-background ink check — one
 * implementation here, so the warning and the PDF's page fill can never
 * disagree about what the background is.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * True for CSS colors that paint nothing: empty, `transparent`, or a
 * fully transparent `rgba()`/`rgb()` (computed styles report `rgba(0, 0,
 * 0, 0)`). Exactly the `typst/inline.ts` semantics — that module
 * re-exports this as `isTransparent`.
 */
export function isTransparentColor(css: string): boolean {
  return (
    !css ||
    css === "transparent" ||
    /^rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(css.replace(/\s+/g, ""))
  );
}

const HEX_RE = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_RE =
  /^rgba?\(\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i;

function channel(part: string): number {
  const n = part.endsWith("%")
    ? (parseFloat(part) / 100) * 255
    : parseFloat(part);
  return Math.min(255, Math.max(0, n));
}

function alpha(part: string | undefined): number {
  if (part === undefined) return 1;
  const n = part.endsWith("%") ? parseFloat(part) / 100 : parseFloat(part);
  return Math.min(1, Math.max(0, n));
}

/**
 * Parse a CSS color to 0-255 sRGB channels. Handles the notations the
 * browser's computed styles and the theme files use: `#rgb(aa)`,
 * `#rrggbb(aa)`, comma- and space-separated `rgb()`/`rgba()`, and the
 * `black`/`white`/`transparent` names. Anything else returns null — the
 * callers treat "unknown" as "not dark", never as a guess.
 */
export function parseCssColor(css: string): Rgba | null {
  const value = css.trim().toLowerCase();
  if (value === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (value === "black") return { r: 0, g: 0, b: 0, a: 1 };
  if (value === "white") return { r: 255, g: 255, b: 255, a: 1 };

  const hex = HEX_RE.exec(value);
  if (hex) {
    let h = hex[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }

  const rgb = RGB_RE.exec(value);
  if (rgb) {
    return {
      r: channel(rgb[1]),
      g: channel(rgb[2]),
      b: channel(rgb[3]),
      a: alpha(rgb[4]),
    };
  }
  return null;
}

/**
 * WCAG relative luminance (0 = black, 1 = white) of a CSS color, or null
 * when the color cannot be parsed.
 */
export function relativeLuminance(css: string): number | null {
  const rgba = parseCssColor(css);
  if (!rgba) return null;
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgba.r) + 0.7152 * lin(rgba.g) + 0.0722 * lin(rgba.b);
}

/**
 * Whether a CSS color is dark enough that printing it as a page background
 * wastes a lot of ink (threshold ≈ 0.5 luminance: every light theme lands
 * near 1, every dark theme near 0 — the midpoint is unambiguous).
 * Unparseable colors are not dark (never warn on a guess).
 */
export function isDarkColor(css: string, threshold = 0.5): boolean {
  const lum = relativeLuminance(css);
  return lum !== null && lum < threshold;
}

/**
 * The page fill the export pipeline paints: the viewer content's painted
 * background, falling back to the app shell's body background (what the
 * user sees around the column), then white — the `resolvePageBackground()`
 * contract `typst/theme.ts#sampleTheme` uses for the PDF's page fill.
 */
export function resolveViewerPageFill(
  viewerContent?: HTMLElement | null,
): string {
  const contentCs = viewerContent
    ? window.getComputedStyle(viewerContent)
    : null;
  const bodyCs = window.getComputedStyle(document.body);
  return (
    (contentCs &&
      !isTransparentColor(contentCs.backgroundColor) &&
      contentCs.backgroundColor) ||
    (!isTransparentColor(bodyCs.backgroundColor) && bodyCs.backgroundColor) ||
    "#ffffff"
  );
}
