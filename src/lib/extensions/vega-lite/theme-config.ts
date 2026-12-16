/**
 * App theme → Vega config (plan §7).
 *
 * Two token sources (this split is a contract — bugs found by
 * `testing/VegaLite-All.md`):
 *
 * - `auto` in the viewer reads live DOM tokens (computed styles on
 *   `#viewer-content`, where the theme CSS is scoped) so charts follow the
 *   app theme, and stays `background: transparent` so the document
 *   background shows through.
 * - **Pinned themes (`theme=light|dark`) and exports use the FIXED palettes
 *   below, never the DOM.** A pinned theme is a self-contained look — it
 *   must not change when the app theme changes — and exports are neutral
 *   documents whose look must not depend on the editor's dark theme
 *   (light-gray-on-white export bug). Pinned themes additionally paint
 *   their own background so a dark chart is legible on a white page and
 *   stable across app themes.
 *
 * Custom themes can steer the categorical palette of *auto* charts by
 * declaring `--vega-category-1` … `--vega-category-8` on
 * `#viewer-content`; anything unset falls back to the palette derived from
 * the theme's own tokens ({@link deriveCategoryPalette}).
 */
import {
  contrastRatio,
  hexToHsl,
  hslToHex,
  relativeLuminance,
} from "$lib/utils/color";

export interface VegaAppThemeInfo {
  type: "light" | "dark";
  themeId: string;
}

/** Concrete font stack for neutral documents (ODT/DOCX export). */
export const EXPORT_FONT_STACK =
  "Liberation Sans, Arial, Helvetica, sans-serif";

const FALLBACK_FONT_STACK = "Helvetica, Arial, sans-serif";

export const FALLBACK_CATEGORY = [
  "#4c78a8",
  "#f58518",
  "#e45756",
  "#72b7b2",
  "#54a24b",
  "#eeca3b",
  "#b279a2",
  "#ff9da6",
];

/** Fixed look per theme: very dark gray on white / light gray on dark. */
const FIXED_TOKENS: Record<"light" | "dark", { fg: string; bg: string }> = {
  light: { fg: "#333333", bg: "#ffffff" },
  dark: { fg: "#e6e6e6", bg: "#202124" },
};

/** Read the app theme from the DOM (setTheme's atomic attributes). */
export function getVegaAppTheme(): VegaAppThemeInfo {
  if (typeof document !== "undefined") {
    const type: "light" | "dark" =
      document.documentElement.getAttribute("data-theme") === "dark"
        ? "dark"
        : "light";
    const themeId =
      document.documentElement.getAttribute("data-theme-id") ?? "unknown";
    return { type, themeId };
  }
  return { type: "light", themeId: "unknown" };
}

/** `theme=auto` follows the app theme; `light`/`dark` force a built-in look. */
export function resolveThemeChoice(choice: string): "light" | "dark" {
  return choice === "light" || choice === "dark"
    ? choice
    : getVegaAppTheme().type;
}

/**
 * `color`/`rgb()`/`rgba()`/`#hex` → `rgba(...)` at the given alpha, for
 * derived paints (grid lines, view stroke). Unparseable values pass through
 * unchanged — safer than dropping the paint entirely.
 */
export function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const digits =
      hex[1].length === 3
        ? hex[1]
            .split("")
            .map((c) => c + c)
            .join("")
        : hex[1];
    const r = parseInt(digits.slice(0, 2), 16);
    const g = parseInt(digits.slice(2, 4), 16);
    const b = parseInt(digits.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(color.trim());
  if (rgb) {
    const [r, g, b] = rgb[1].split(",").map((part) => part.trim());
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

interface ThemeTokens {
  fg: string;
  font: string;
  category: string[];
}

function fixedTokens(theme: "light" | "dark"): ThemeTokens {
  return {
    fg: FIXED_TOKENS[theme].fg,
    font: FALLBACK_FONT_STACK,
    category: FALLBACK_CATEGORY,
  };
}

/**
 * The categorical palette as the viewer resolves it. Custom themes steer
 * via `--vega-category-1..8` on `#viewer-content`; without overrides the
 * palette is **derived from the theme's own tokens** so every theme — and
 * every custom theme — gets chart colors that match it ({@link
 * deriveCategoryPalette}). Shared with the Mermaid scale tokens so charts
 * across diagram types carry one palette.
 */
export function readCategoryPalette(): string[] {
  return domTokens(getVegaAppTheme().type).category;
}

/** Skin tokens the derivation falls back to (the built-in skins in app.css). */
const FALLBACK_ACCENT: Record<"light" | "dark", string> = {
  light: "#e94560",
  dark: "#ff6b81",
};
const FALLBACK_BACKGROUND: Record<"light" | "dark", string> = {
  light: "#fafafa",
  dark: "#15171c",
};

/**
 * Hue wheel around the theme's accent hue. Offsets are spaced ≥ 25° so no
 * two colors differ by hue alone in a confusable way; the alternating
 * contrast targets below add the luminance separation that carries the
 * palette through red-green color-vision deficiency and grayscale.
 */
export const CATEGORY_HUE_OFFSETS = [
  0, 28, 55, 85, 120, 155, 190, 215, 240, 270, 300, 330,
];

/**
 * Series draw order. Adjacent series (pie neighbors, consecutive chart
 * bars) must NOT take adjacent palette entries — a two-slice quiet pie
 * once drew the first two steps of a fine gray ramp and looked
 * monochrome. Slot `i` draws raw entry `(i * SERIES_STRIDE) % 12`; stride
 * 5 is coprime with 12, so wrap-around neighbors sit five raw steps apart
 * too. Slot 0 stays raw 0 — the entry carrying the accent hue.
 */
export const SERIES_STRIDE = 5;

export function spreadSeries<T>(raw: T[]): T[] {
  return raw.map((_, i) => raw[(i * SERIES_STRIDE) % raw.length]);
}

/**
 * Contrast targets against the page background, alternating by index — the
 * MARK band (bars, lines, small marks: data marks with no text on them).
 * "Right in the middle": stronger than the fill band's page-polarity
 * areas, lighter than the ink wheel's structural lines. Light skins put
 * chart marks darker than the page (3.3:1 / 5.2:1), dark skins lighter
 * (6.5:1 / 9:1); the solved lightness keeps each mark's label ink above
 * 4.5:1.
 */
const CATEGORY_CONTRAST_TARGETS: Record<"light" | "dark", [number, number]> = {
  light: [3.3, 5.2],
  dark: [6.5, 9],
};

/**
 * The FILL band: large colored areas — especially ones carrying text —
 * follow the PAGE's polarity (light fills on light themes, dark fills on
 * dark ones). The good-looking families already did this (box surfaces at
 * ~1.1–1.55:1 off the page); the series-driven families (pie, journey,
 * mindmap, gitGraph, timeline, C4, sankey) solved their fills at 3–8:1 and
 * read inverted against the app theme, with the theme's label ink left
 * unreadable on them. The band's top end (2.5:1) is where the theme's own
 * ink still clears 4.5:1 on every fill, and the whole band stays inside
 * the page's look — Tufte's "light gray vs dark gray when it does the job".
 */
const FILL_CONTRAST: [number, number] = [1.15, 2.5];

function accentHueOf(accent: string, dark: boolean): number {
  return (
    hexToHsl(accent)?.h ?? hexToHsl(FALLBACK_ACCENT[dark ? "dark" : "light"])!.h
  );
}

function accentSaturationOf(accent: string): number {
  return Math.min(Math.max(hexToHsl(accent)?.s ?? 35, 28), 45);
}

/**
 * Derive the 12-color MARK palette from the theme's accent hue and page
 * background: hues rotate around the accent (so every theme's charts read
 * "in family"), saturation stays in the muted band chart-color guidance
 * calls for — 28–45%, the Wong/ColorBrewer range; Tufte's "don't separate
 * two categories with red vs blue when light gray vs dark gray does the
 * job — reserve high-contrast color for the focal value" is the same
 * verdict from the design side — and lightness is solved per color so the
 * alternating contrast targets hold exactly. Deterministic — same inputs,
 * same palette. This is also the palette Vega-Lite charts share.
 */
export function deriveCategoryPalette(
  accent: string,
  background: string,
  dark: boolean,
): string[] {
  const hue = accentHueOf(accent, dark);
  const saturation = accentSaturationOf(accent);
  const targets = CATEGORY_CONTRAST_TARGETS[dark ? "dark" : "light"];
  return spreadSeries(
    CATEGORY_HUE_OFFSETS.map((offset, index) =>
      contrastColor(hue + offset, saturation, background, targets[index % 2]),
    ),
  );
}

/**
 * The FILL palette (page-polarity areas, both schemes): `tinted` draws the
 * accent-hued wheel at alternating 1.25:1 / 2.3:1 bands (the CVD luminance
 * separation survives inside the band), `quiet` draws theme-tinted grays
 * across the whole band. Returned in series-slot order (spread — see
 * {@link spreadSeries}).
 */
export function deriveFillPalette(
  accent: string,
  background: string,
  dark: boolean,
  scheme: "quiet" | "tinted",
): string[] {
  const hue = accentHueOf(accent, dark);
  const raw = Array.from({ length: 12 }, (_, index) => {
    if (scheme === "tinted") {
      return contrastColor(
        hue + CATEGORY_HUE_OFFSETS[index],
        32,
        background,
        index % 2 === 0 ? 1.25 : 2.3,
      );
    }
    const contrast =
      FILL_CONTRAST[0] + ((FILL_CONTRAST[1] - FILL_CONTRAST[0]) * index) / 11;
    return contrastColor(hue, 7, background, contrast);
  });
  return spreadSeries(raw);
}

/**
 * The MARK palette (bars, lines, small marks — no text sits on them):
 * `tinted` is {@link deriveCategoryPalette} (the muted wheel), `quiet`
 * draws theme-tinted grays through the middle of the mark band. Returned
 * in series-slot order.
 */
export function deriveMarkPalette(
  accent: string,
  background: string,
  dark: boolean,
  scheme: "quiet" | "tinted",
): string[] {
  if (scheme === "tinted") {
    return deriveCategoryPalette(accent, background, dark);
  }
  const hue = accentHueOf(accent, dark);
  return spreadSeries(
    Array.from({ length: 12 }, (_, index) =>
      contrastColor(hue, 7, background, 3.2 + (2.8 * index) / 11),
    ),
  );
}

/** Binary-search the HSL lightness whose color hits `target` luminance. */
function lightnessForLuminance(
  hue: number,
  saturation: number,
  target: number,
): number {
  let lo = 0;
  let hi = 100;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    const luminance = relativeLuminance(hslToHex(hue, saturation, mid)) ?? 0;
    if (luminance < target) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/**
 * A color at `hue`/`saturation` with its lightness solved to stand at least
 * `contrast` off `background` — the building block behind every band above
 * and the ink variants. The solve ends with a fine nudge away from the
 * page so 8-bit hex quantization can never land under the contract.
 */
export function contrastColor(
  hue: number,
  saturation: number,
  background: string,
  contrast: number,
): string {
  const backgroundLuminance = relativeLuminance(background) ?? 0.9;
  const awayFromPage = backgroundLuminance > 0.5 ? -1 : 1;
  const target =
    backgroundLuminance > 0.5
      ? (backgroundLuminance + 0.05) / contrast - 0.05
      : (backgroundLuminance + 0.05) * contrast - 0.05;
  let lightness = lightnessForLuminance(hue, saturation, target);
  let color = hslToHex(hue, saturation, lightness);
  for (let guard = 0; guard < 16; guard++) {
    const achieved = contrastRatio(color, background);
    if (achieved !== null && achieved >= contrast) break;
    lightness += awayFromPage * 0.1;
    color = hslToHex(hue, saturation, lightness);
  }
  return color;
}

/**
 * The on-page "ink" variant of a palette color: same hue and saturation,
 * lightness solved for 4.5:1 against the page background. Mermaid derives
 * these as `invert(color)` (`cScaleInv*`, `gitInv*`), which keeps the
 * luminance and therefore paints lines/markers at page-luminance — the
 * timeline's section lines and mindmap's strokes disappeared into light
 * backgrounds. All upstream consumers paint on the page (timeline section
 * lines, mindmap strokes, gitGraph commit highlights), so page contrast is
 * the right target; ink on a colored fill stays `contrastInk`'s job.
 */
export function inkVariant(
  color: string,
  background: string,
  contrast = 4.5,
): string {
  const hsl = hexToHsl(color);
  if (!hsl) return color;
  if (relativeLuminance(background) === null) {
    // No page to solve against: keep the hue family, solve against the
    // opposite pole of the color itself.
    return contrastColor(
      hsl.h,
      hsl.s,
      (relativeLuminance(color) ?? 0) > 0.5 ? "#000000" : "#ffffff",
      contrast,
    );
  }
  return contrastColor(hsl.h, hsl.s, background, contrast);
}

function domTokens(theme: "light" | "dark"): ThemeTokens {
  const fallback = fixedTokens(theme);
  if (
    typeof document === "undefined" ||
    typeof getComputedStyle !== "function"
  ) {
    return fallback;
  }
  const host =
    document.getElementById("viewer-content") ?? document.documentElement;
  const computed = getComputedStyle(host);
  const fg = computed.color || fallback.fg;
  const font = computed.fontFamily || fallback.font;
  const derived = deriveCategoryPalette(
    computed.getPropertyValue("--accent").trim() || FALLBACK_ACCENT[theme],
    computed.getPropertyValue("--bg-primary").trim() ||
      FALLBACK_BACKGROUND[theme],
    theme === "dark",
  );
  const category: string[] = [];
  let anyOverride = false;
  for (let i = 1; i <= FALLBACK_CATEGORY.length; i++) {
    const value = computed.getPropertyValue(`--vega-category-${i}`).trim();
    if (value) anyOverride = true;
    category.push(value || derived[i - 1]);
  }
  // No explicit overrides: the full derived wheel (12 colors) — consumers
  // that need more slots than that cycle the palette, consumers that need
  // fewer take from the front, so pie slices 1..8 and Vega series 1..8
  // always show the same colors. With any override, the documented 8-slot
  // palette wins and cycles as before.
  return { fg, font, category: anyOverride ? category : derived };
}

export interface VegaConfigOptions {
  /** Force the font (exports pin the concrete neutral stack). */
  font?: string;
  /** Read live DOM tokens (viewer `auto`); false = fixed palette. */
  useDomTokens?: boolean;
  /** Paint the theme's own background (pinned themes); auto stays transparent. */
  paintBackground?: boolean;
}

/**
 * The Vega config base for a theme. Passed as `opt.config` to
 * `vl.compile` — the spec's own `config` object overrides it per-key.
 */
export function buildVegaConfig(
  theme: "light" | "dark",
  opts?: VegaConfigOptions,
): Record<string, unknown> {
  const tokens = opts?.useDomTokens ? domTokens(theme) : fixedTokens(theme);
  const fg = tokens.fg;
  return {
    background: opts?.paintBackground ? FIXED_TOKENS[theme].bg : "transparent",
    font: opts?.font ?? tokens.font,
    range: { category: tokens.category },
    mark: { color: tokens.category[0] },
    // Text marks have a hardcoded black default that `mark.color` does NOT
    // override — only `config.text.color` moves their fill (pinned by the
    // upgrade-contract test). Without this, value labels stay black on dark
    // themes.
    text: { color: fg },
    axis: {
      domainColor: fg,
      gridColor: withAlpha(fg, 0.15),
      tickColor: fg,
      labelColor: fg,
      titleColor: fg,
    },
    legend: {
      labelColor: fg,
      titleColor: fg,
    },
    title: {
      color: fg,
      subtitleColor: withAlpha(fg, 0.7),
    },
    view: {
      stroke: withAlpha(fg, 0.2),
    },
  };
}
