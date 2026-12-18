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

/**
 * WCAG contrast ratio [1, 21] between two CSS colors, or null when either
 * cannot be parsed. Used by the chart-palette derivation
 * (vega-lite/theme-config) and diagram label ink (mermaid/theme) to keep
 * fills and text within accessible contrast of their surroundings.
 */
export function contrastRatio(a: string, b: string): number | null {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export interface Hsl {
  /** Hue in degrees [0, 360). */
  h: number;
  /** Saturation in percent [0, 100]. */
  s: number;
  /** Lightness in percent [0, 100]. */
  l: number;
}

/** SRGB channels → HSL. `null` when the color cannot be parsed. */
export function hexToHsl(css: string): Hsl | null {
  const rgba = parseCssColor(css);
  if (!rgba) return null;
  const r = rgba.r / 255;
  const g = rgba.g / 255;
  const b = rgba.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h =
      max === r
        ? (g - b) / d + (g < b ? 6 : 0)
        : max === g
          ? (b - r) / d + 2
          : (r - g) / d + 4;
    h *= 60;
  }
  return { h: (h + 360) % 360, s: s * 100, l: l * 100 };
}

/** HSL → `#rrggbb` (channels clamped, hue wrapped). */
export function hslToHex(h: number, s: number, l: number): string {
  const hue = (((h % 360) + 360) % 360) / 30;
  const sat = Math.min(Math.max(s, 0), 100) / 100;
  const light = Math.min(Math.max(l, 0), 100) / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel8 = (n: number): number => {
    const k = (n + hue) % 12;
    return Math.round(
      255 * (light - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)))),
    );
  };
  const hex = (v: number): string => v.toString(16).padStart(2, "0");
  return `#${hex(channel8(0))}${hex(channel8(8))}${hex(channel8(4))}`;
}
