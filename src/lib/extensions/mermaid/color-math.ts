/**
 * CSS color math for SVG paint materialization (svg-paint.ts): parsing
 * functional `rgb()`/`rgba()`/`hsl()`/`hsla()` colors and normalizing them
 * to SVG 1.1 paint. Pure string/number transforms, split out of svg-paint's
 * cascade machinery.
 */

export function findClosingParen(text: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Parse a CSS `rgb()`/`rgba()`/`hsl()`/`hsla()` color into channels, or
 * `null` for any other value (hex, keywords, `url(…)`, `none`, …).
 */
export function parseFunctionalColor(
  value: string,
): { r: number; g: number; b: number; a: number } | null {
  const rgb =
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+)\s*)?\)$/.exec(
      value,
    );
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : parseFloat(rgb[4]);
    return {
      r: channel(rgb[1]),
      g: channel(rgb[2]),
      b: channel(rgb[3]),
      a: clamp01(alpha),
    };
  }
  const hsl =
    /^hsla?\(\s*(-?[\d.]+)(?:deg)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%(?:\s*,\s*([\d.]+)\s*)?\)$/.exec(
      value,
    );
  if (hsl) {
    const alpha = hsl[4] === undefined ? 1 : parseFloat(hsl[4]);
    const { r, g, b } = hslToRgb(
      ((parseFloat(hsl[1]) % 360) + 360) % 360,
      clamp01(parseFloat(hsl[2]) / 100),
      clamp01(parseFloat(hsl[3]) / 100),
    );
    return { r, g, b, a: clamp01(alpha) };
  }
  return null;
}

const channel = (v: string): number =>
  Math.min(255, Math.max(0, Math.round(parseFloat(v))));

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;

function hslToRgb(
  h: number,
  s: number,
  l: number,
): { r: number; g: number; b: number } {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const seg = Math.floor(h / 60) % 6;
  const [r, g, b] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][seg];
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

/**
 * `rgba()`/`hsla()` are CSS Color syntax that SVG 1.1 paint attributes do
 * not accept (LibreOffice's svgio parses SVG 1.1), so alpha moves to
 * `fill-opacity` / `stroke-opacity` / `stop-opacity` and the color becomes
 * `#rrggbb` — the same contract as fo-labels' `applyFill`. Other values
 * pass through unchanged.
 */
export function normalizeColorValue(value: string, prop: string): string {
  if (
    prop !== "fill" &&
    prop !== "stroke" &&
    prop !== "stop-color" &&
    prop !== "color"
  ) {
    return value;
  }
  const parsed = parseFunctionalColor(value);
  if (!parsed) return value;
  const hex = (v: number): string => v.toString(16).padStart(2, "0");
  return `#${hex(parsed.r)}${hex(parsed.g)}${hex(parsed.b)}`;
}
