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
import { hexToHsl, hslToHex, relativeLuminance } from "$lib/utils/color";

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
const CATEGORY_HUE_OFFSETS = [
  0, 28, 55, 85, 120, 155, 190, 215, 240, 270, 300, 330,
];

/**
 * Contrast targets against the page background, alternating by index.
 * Light skins put chart fills darker than the page (3.3:1 / 5.2:1), dark
 * skins lighter (6.5:1 / 9:1). Both clear WCAG 1.4.11's 3:1 for graphical
 * objects, and the solved lightness keeps each fill's label ink (the better
 * of near-black / near-white) above 4.5:1 — fills in the mid-luminance band
 * are the only ones where either ink can reach that.
 */
const CATEGORY_CONTRAST_TARGETS: Record<"light" | "dark", [number, number]> = {
  light: [3.3, 5.2],
  dark: [6.5, 9],
};

/**
 * Derive the 12-color categorical palette from the theme's accent hue and
 * page background: hues rotate around the accent (so every theme's charts
 * read "in family"), saturation stays in the muted band chart-color
 * guidance calls for — 28–45%, the Wong/ColorBrewer range; Tufte's "light
 * gray vs dark gray when it does the job, reserve high-contrast color for
 * the focal value" is the same verdict from the design side — and
 * lightness is solved per color so the alternating contrast targets hold
 * exactly. Deterministic — same inputs, same palette.
 */
export function deriveCategoryPalette(
  accent: string,
  background: string,
  dark: boolean,
): string[] {
  const accentHsl = hexToHsl(accent);
  const hue =
    accentHsl?.h ?? hexToHsl(FALLBACK_ACCENT[dark ? "dark" : "light"])!.h;
  const saturation = Math.min(Math.max(accentHsl?.s ?? 35, 28), 45);
  const backgroundLuminance =
    relativeLuminance(background) ?? (dark ? 0.05 : 0.9);
  const targets = CATEGORY_CONTRAST_TARGETS[dark ? "dark" : "light"];
  return CATEGORY_HUE_OFFSETS.map((offset, index) => {
    const target = targets[index % 2];
    // Relative luminance the fill needs to hit `target` against the page.
    const targetLuminance =
      backgroundLuminance > 0.5
        ? (backgroundLuminance + 0.05) / target - 0.05
        : (backgroundLuminance + 0.05) * target - 0.05;
    const colorHue = hue + offset;
    return hslToHex(
      colorHue,
      saturation,
      lightnessForLuminance(colorHue, saturation, targetLuminance),
    );
  });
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
 * The on-page "ink" variant of a palette color: same hue and saturation,
 * lightness solved for 4.5:1 against the page background. Mermaid derives
 * these as `invert(color)` (`cScaleInv*`, `gitInv*`), which keeps the
 * luminance and therefore paints lines/markers at page-luminance — the
 * timeline's section lines and mindmap's strokes disappeared into light
 * backgrounds. All upstream consumers paint on the page (timeline section
 * lines, mindmap strokes, gitGraph commit highlights), so page contrast is
 * the right target; ink on a colored fill stays `contrastInk`'s job.
 */
/**
 * A color at `hue`/`saturation` with its lightness solved to stand exactly
 * `contrast` off `background`. The building block behind the ink variants
 * and the tinted scheme's box fill.
 */
export function contrastColor(
  hue: number,
  saturation: number,
  background: string,
  contrast: number,
): string {
  let backgroundLuminance = relativeLuminance(background);
  if (backgroundLuminance === null) {
    backgroundLuminance = 0.9;
  }
  // Solve slightly above the target so 8-bit hex quantization of the
  // computed lightness never lands under the line.
  const safety = contrast + 0.2;
  const target =
    backgroundLuminance > 0.5
      ? (backgroundLuminance + 0.05) / safety - 0.05
      : (backgroundLuminance + 0.05) * safety - 0.05;
  return hslToHex(
    hue,
    saturation,
    lightnessForLuminance(hue, saturation, target),
  );
}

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

/**
 * The `quiet` scheme's series ramp: twelve theme-tinted grays (the accent
 * hue at ~7% saturation) stepped by contrast against the page — slot 0
 * stands 8:1 off the page, slot 11 clears 3:1 (WCAG's graphical-object
 * floor), every step between distinct. Grays separate by luminance alone,
 * so the ramp spends its whole range there instead of the wheel's
 * alternating bands. Tufte's gray-first rule ("light gray vs dark gray when
 * it does the job") is what this ramp implements; the darkest slots carry
 * the roles the reader reads first.
 */
export function deriveGrayPalette(
  accent: string,
  background: string,
  dark: boolean,
): string[] {
  const accentHsl = hexToHsl(accent);
  const hue =
    accentHsl?.h ?? hexToHsl(FALLBACK_ACCENT[dark ? "dark" : "light"])!.h;
  const backgroundLuminance =
    relativeLuminance(background) ?? (dark ? 0.05 : 0.9);
  return Array.from({ length: 12 }, (_, index) => {
    const contrast = 8 - (5 * index) / 11;
    const targetLuminance =
      backgroundLuminance > 0.5
        ? (backgroundLuminance + 0.05) / contrast - 0.05
        : (backgroundLuminance + 0.05) * contrast - 0.05;
    return hslToHex(hue, 7, lightnessForLuminance(hue, 7, targetLuminance));
  });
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
