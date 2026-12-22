/**
 * Universal diagram color model — one seed-to-palette generator shared by
 * Mermaid, Vega-Lite, and future diagram/chart extensions.
 *
 * Architecture:
 * 1. A 7-token seed (`DiagramSeedTokens`: `accent`, `bgPrimary`,
 *    `bgSecondary`, `bgTertiary`, `textPrimary`, `textSecondary`, `border`)
 *    comes either from:
 *    - the active App Theme's live CSS variables on `#viewer-content`
 *      (for the adaptive `quiet` and `tinted` schemes),
 *    - the App Theme's **light form** (`lightProjection`: live `--accent`
 *      projected onto the built-in light skin surfaces, for print/export), or
 *    - an immutable entry in {@link FIXED_DIAGRAM_THEMES} (ready-made fixed
 *      light and dark themes that render identically in every App Theme).
 * 2. Together with the voice (`DiagramScheme`: `"quiet"` or `"tinted"`),
 *    {@link buildDiagramPalette} solves all structural surfaces and all five
 *    data-visualization scale roles (`categoryFill`, `categoryMark`,
 *    `ordinal`, `ramp`, `heatmap`, `diverging`) against the page background.
 */
import {
  contrastRatio,
  hexToHsl,
  hslToHex,
  relativeLuminance,
} from "$lib/utils/color";

/**
 * The two voices a seed palette can speak in:
 * - `quiet` — the Tufte-forward default: neutral boxes and theme-tinted gray
 *   series/ramps ("don't separate two categories with red vs blue when light
 *   gray vs dark gray does the job").
 * - `tinted` — muted accent-family box fills, the muted 12-hue categorical
 *   wheel (28–45% saturation, Wong/ColorBrewer band), and accent-anchored
 *   sequential/heatmap/diverging ramps.
 */
export type DiagramScheme = "quiet" | "tinted";

export function isDiagramScheme(name: unknown): name is DiagramScheme {
  return name === "quiet" || name === "tinted";
}

/**
 * The active app theme's identity, as the diagram renderers key their caches
 * on it (and as the pre-render passes snapshot it into the markdown-it env —
 * see `extensions/fence-render-cache.ts`). `type` is `"dark"` for dark app
 * themes and `"default"` otherwise (Mermaid's vocabulary: its stock light
 * theme is named `default`); `themeId` is the stable theme id from
 * `data-theme-id` (custom themes included).
 */
export interface AppThemeInfo {
  type: "default" | "dark";
  themeId: string;
}

/**
 * Read the app theme from the DOM (setTheme's atomic `data-theme` /
 * `data-theme-id` attributes on `<html>`). The single home of this read —
 * Mermaid, Vega-Lite, and SMILES all key their renders on it. Reads from
 * the DOM (rather than the viewer store) to avoid a circular dependency;
 * DOM-less environments report the built-in light theme.
 */
export function getAppTheme(): AppThemeInfo {
  if (typeof document !== "undefined") {
    const type: AppThemeInfo["type"] =
      document.documentElement.getAttribute("data-theme") === "dark"
        ? "dark"
        : "default";
    const themeId =
      document.documentElement.getAttribute("data-theme-id") ?? "unknown";
    return { type, themeId };
  }
  return { type: "default", themeId: "unknown" };
}

/**
 * The seven theme tokens that feed diagram surface and scale derivation,
 * plus the optional `--mermaid-main-bkg` node-fill pin for custom themes.
 */
export interface DiagramSeedTokens {
  accent: string;
  bgPrimary: string;
  bgSecondary: string;
  bgTertiary: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  mainBkgOverride?: string | null;
}

/**
 * Built-in skin fallbacks (mirroring `:root` and `[data-theme="light"]` in
 * `src/app.css`). Any token a custom theme omits falls back to these.
 */
export const FALLBACK_SEED_TOKENS: Record<"light" | "dark", DiagramSeedTokens> =
  {
    light: {
      accent: "#e94560",
      bgPrimary: "#fafafa",
      bgSecondary: "#ffffff",
      bgTertiary: "#f5f5f5",
      textPrimary: "#2d2d2d",
      textSecondary: "#6b7280",
      border: "#e5e7eb",
      mainBkgOverride: null,
    },
    dark: {
      accent: "#ff6b81",
      bgPrimary: "#15171c",
      bgSecondary: "#1c1f26",
      bgTertiary: "#262a33",
      textPrimary: "#eaeaea",
      textSecondary: "#9aa4b2",
      border: "#2f343e",
      mainBkgOverride: null,
    },
  };

/** Classic 8-color categorical fallback (neutral exports without themes). */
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

/**
 * Ready-made fixed diagram theme definition: an immutable 7-token seed,
 * its light/dark polarity, and the voice (`quiet` or `tinted`) it uses.
 */
export interface FixedDiagramThemeSpec {
  dark: boolean;
  scheme: DiagramScheme;
  tokens: DiagramSeedTokens;
}

/**
 * The 14 universal fixed diagram themes (7 light/dark pairs). Names are
 * deliberately distinct from Mermaid's 10 upstream stock themes (`default`,
 * `dark`, `forest`, `neutral`, `neo`, `neo-dark`, `redux`, `redux-dark`,
 * `redux-color`, `redux-dark-color`) so every name has one unambiguous
 * meaning across Mermaid, Vega-Lite, and future diagram libraries.
 */
export const FIXED_DIAGRAM_THEMES = {
  paper: {
    dark: false,
    scheme: "tinted",
    tokens: {
      accent: "#4c78a8",
      bgPrimary: "#ffffff",
      bgSecondary: "#f6f8fa",
      bgTertiary: "#eef1f5",
      textPrimary: "#333333",
      textSecondary: "#57606a",
      border: "#d1d9e0",
      mainBkgOverride: null,
    },
  },
  charcoal: {
    dark: true,
    scheme: "tinted",
    tokens: {
      accent: "#6baed6",
      bgPrimary: "#202124",
      bgSecondary: "#292a2d",
      bgTertiary: "#35363a",
      textPrimary: "#e6e6e6",
      textSecondary: "#9aa0a6",
      border: "#44474e",
      mainBkgOverride: null,
    },
  },
  mono: {
    dark: false,
    scheme: "quiet",
    tokens: {
      accent: "#57606a",
      bgPrimary: "#ffffff",
      bgSecondary: "#f6f7f8",
      bgTertiary: "#ededf0",
      textPrimary: "#24292e",
      textSecondary: "#57606a",
      border: "#d0d7de",
      mainBkgOverride: null,
    },
  },
  "mono-dark": {
    dark: true,
    scheme: "quiet",
    tokens: {
      accent: "#9aa0a6",
      bgPrimary: "#202124",
      bgSecondary: "#28292c",
      bgTertiary: "#323438",
      textPrimary: "#e6e6e6",
      textSecondary: "#9aa0a6",
      border: "#44474e",
      mainBkgOverride: null,
    },
  },
  pine: {
    dark: false,
    scheme: "tinted",
    tokens: {
      accent: "#2e7d32",
      bgPrimary: "#f7faf7",
      bgSecondary: "#ecf4ec",
      bgTertiary: "#e1ede1",
      textPrimary: "#1f3322",
      textSecondary: "#4e6b52",
      border: "#c5dcc6",
      mainBkgOverride: null,
    },
  },
  "pine-dark": {
    dark: true,
    scheme: "tinted",
    tokens: {
      accent: "#66bb6a",
      bgPrimary: "#162019",
      bgSecondary: "#1e2c22",
      bgTertiary: "#27382c",
      textPrimary: "#e2efe4",
      textSecondary: "#94b399",
      border: "#354d3c",
      mainBkgOverride: null,
    },
  },
  ocean: {
    dark: false,
    scheme: "tinted",
    tokens: {
      accent: "#0077b6",
      bgPrimary: "#f5f9fc",
      bgSecondary: "#e8f2f8",
      bgTertiary: "#dcebf4",
      textPrimary: "#1b3a4b",
      textSecondary: "#527387",
      border: "#c4dceb",
      mainBkgOverride: null,
    },
  },
  "ocean-dark": {
    dark: true,
    scheme: "tinted",
    tokens: {
      accent: "#48cae4",
      bgPrimary: "#121d2b",
      bgSecondary: "#19283a",
      bgTertiary: "#22344a",
      textPrimary: "#e0edf7",
      textSecondary: "#8da9c4",
      border: "#2e4661",
      mainBkgOverride: null,
    },
  },
  warm: {
    dark: false,
    scheme: "tinted",
    tokens: {
      accent: "#d95f02",
      bgPrimary: "#fdf9f3",
      bgSecondary: "#f7efe2",
      bgTertiary: "#f0e5d3",
      textPrimary: "#3d2b1f",
      textSecondary: "#78604e",
      border: "#e3d1b8",
      mainBkgOverride: null,
    },
  },
  "warm-dark": {
    dark: true,
    scheme: "tinted",
    tokens: {
      accent: "#f48c42",
      bgPrimary: "#221a15",
      bgSecondary: "#2c221b",
      bgTertiary: "#382b22",
      textPrimary: "#eee0cd",
      textSecondary: "#b39b80",
      border: "#4c382a",
      mainBkgOverride: null,
    },
  },
  "nord-light": {
    dark: false,
    scheme: "tinted",
    tokens: {
      accent: "#5e81ac",
      bgPrimary: "#eceff4",
      bgSecondary: "#e5e9f0",
      bgTertiary: "#d8dee9",
      textPrimary: "#2e3440",
      textSecondary: "#4c566a",
      border: "#c8d0e0",
      mainBkgOverride: null,
    },
  },
  nord: {
    dark: true,
    scheme: "tinted",
    tokens: {
      accent: "#88c0d0",
      bgPrimary: "#2e3440",
      bgSecondary: "#3b4252",
      bgTertiary: "#434c5e",
      textPrimary: "#d8dee9",
      textSecondary: "#8896ab",
      border: "#4c566a",
      mainBkgOverride: null,
    },
  },
  "github-light": {
    dark: false,
    scheme: "tinted",
    tokens: {
      accent: "#0969da",
      bgPrimary: "#ffffff",
      bgSecondary: "#f6f8fa",
      bgTertiary: "#eaeef2",
      textPrimary: "#24292e",
      textSecondary: "#57606a",
      border: "#d1d9e0",
      mainBkgOverride: null,
    },
  },
  "github-dark": {
    dark: true,
    scheme: "tinted",
    tokens: {
      accent: "#58a6ff",
      bgPrimary: "#0d1117",
      bgSecondary: "#161b22",
      bgTertiary: "#21262d",
      textPrimary: "#c9d1d9",
      textSecondary: "#8b949e",
      border: "#30363d",
      mainBkgOverride: null,
    },
  },
} as const satisfies Record<string, FixedDiagramThemeSpec>;

export type FixedDiagramTheme = keyof typeof FIXED_DIAGRAM_THEMES;

export const FIXED_DIAGRAM_THEME_NAMES = Object.keys(
  FIXED_DIAGRAM_THEMES,
) as FixedDiagramTheme[];

export function isFixedDiagramTheme(name: unknown): name is FixedDiagramTheme {
  return (
    typeof name === "string" &&
    Object.prototype.hasOwnProperty.call(FIXED_DIAGRAM_THEMES, name)
  );
}

/**
 * Resolve a fixed diagram theme name or alias (`light` → `paper`, and
 * `dark` → `charcoal` when `allowDarkAlias` is true; Mermaid sets
 * `allowDarkAlias = false` because `dark` is a stock Mermaid theme).
 */
export function resolveFixedDiagramTheme(
  name: unknown,
  allowDarkAlias = true,
): FixedDiagramTheme | null {
  if (isFixedDiagramTheme(name)) return name;
  if (name === "light") return "paper";
  if (allowDarkAlias && name === "dark") return "charcoal";
  return null;
}

/**
 * Read the 7 viewer tokens from `#viewer-content` (where App Theme CSS is
 * scoped). When `lightProjection` is true (exports that keep the document's
 * themes), only `--accent` is read live while surfaces and inks come from
 * the built-in light skin and `--mermaid-main-bkg` is dropped so dark themes
 * export in their light form onto white paper.
 */
export function readViewerSeedTokens(
  dark: boolean,
  lightProjection = false,
): DiagramSeedTokens {
  const surfaceFallback =
    FALLBACK_SEED_TOKENS[lightProjection || !dark ? "light" : "dark"];
  const accentFallback = FALLBACK_SEED_TOKENS[dark ? "dark" : "light"].accent;
  const tokens: DiagramSeedTokens = {
    ...surfaceFallback,
    accent: accentFallback,
    mainBkgOverride: null,
  };
  if (
    typeof document === "undefined" ||
    typeof getComputedStyle !== "function"
  ) {
    return tokens;
  }
  const viewerEl = document.getElementById("viewer-content");
  if (!viewerEl) return tokens;
  const computed = getComputedStyle(viewerEl);
  const read = (name: string, fallbackValue: string): string =>
    computed.getPropertyValue(name).trim() || fallbackValue;
  tokens.accent = read("--accent", accentFallback);
  if (lightProjection) return tokens;
  tokens.bgPrimary = read("--bg-primary", surfaceFallback.bgPrimary);
  tokens.bgSecondary = read("--bg-secondary", surfaceFallback.bgSecondary);
  tokens.bgTertiary = read("--bg-tertiary", surfaceFallback.bgTertiary);
  tokens.textPrimary = read("--text-primary", surfaceFallback.textPrimary);
  tokens.textSecondary = read(
    "--text-secondary",
    surfaceFallback.textSecondary,
  );
  tokens.border = read("--border", surfaceFallback.border);
  tokens.mainBkgOverride =
    computed.getPropertyValue("--mermaid-main-bkg").trim() || null;
  return tokens;
}

export interface CategoryOverrides {
  /**
   * Explicit 8 category slots (index 0 = `--diagram-category-1`), `null`
   * for slots the theme left unset; `null` overall when no slot is set.
   * `--diagram-category-1..8` is the primary hook, `--vega-category-1..8`
   * the deprecated per-slot alias.
   */
  colors: Array<string | null> | null;
  /**
   * Named Vega scheme from `--diagram-category-scheme` on `#viewer-content`
   * (e.g. `tableau10`, `set2`, `dark2`); `null` when unset.
   */
  scheme: string | null;
}

/**
 * Read custom-theme category overrides from `#viewer-content`. Explicit
 * slots win; consumers fill the gaps from their own derived palette via
 * {@link fillCategorySlots}, so each band keeps its contrast contract.
 */
export function readCategoryOverrides(): CategoryOverrides {
  if (
    typeof document === "undefined" ||
    typeof getComputedStyle !== "function"
  ) {
    return { colors: null, scheme: null };
  }
  const host =
    document.getElementById("viewer-content") ?? document.documentElement;
  const computed = getComputedStyle(host);
  const colors: Array<string | null> = [];
  let anySlot = false;
  for (let i = 1; i <= FALLBACK_CATEGORY.length; i++) {
    const primary = computed.getPropertyValue(`--diagram-category-${i}`).trim();
    const legacy = computed.getPropertyValue(`--vega-category-${i}`).trim();
    const value = primary || legacy;
    if (value) anySlot = true;
    colors.push(value || null);
  }
  const schemeRaw = computed
    .getPropertyValue("--diagram-category-scheme")
    .trim()
    .replace(/^["']|["']$/g, "");
  return {
    colors: anySlot ? colors : null,
    scheme: schemeRaw || null,
  };
}

/**
 * Overlay explicit category slots onto a derived palette, keeping the
 * derived color for every slot the theme left unset — a partial override
 * never lands outside its band's contrast contract. Returns `null` when
 * there is nothing to overlay.
 */
export function fillCategorySlots(
  derived: readonly string[],
  explicit: Array<string | null> | null | undefined,
): string[] | null {
  if (!explicit) return null;
  return explicit.map(
    (value, index) => value || derived[index] || FALLBACK_CATEGORY[index],
  );
}

/* ─────────────────────────── color math & bands ────────────────────────── */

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
 * Light skins put chart marks darker than the page (3.3:1 / 5.2:1), dark
 * skins lighter (6.5:1 / 9:1); the solved lightness keeps each mark's
 * label ink above 4.5:1.
 */
const CATEGORY_CONTRAST_TARGETS: Record<"light" | "dark", [number, number]> = {
  light: [3.3, 5.2],
  dark: [6.5, 9],
};

/**
 * The FILL band: large colored areas — especially ones carrying text —
 * follow the PAGE's polarity (light fills on light themes, dark fills on
 * dark ones, 1.15–2.5:1 off the page) so the theme's label ink clears
 * 4.5:1 on every fill.
 */
const FILL_CONTRAST: [number, number] = [1.15, 2.5];

function accentHueOf(accent: string, dark: boolean): number {
  return (
    hexToHsl(accent)?.h ??
    hexToHsl(FALLBACK_SEED_TOKENS[dark ? "dark" : "light"].accent)!.h
  );
}

function accentSaturationOf(accent: string): number {
  return Math.min(Math.max(hexToHsl(accent)?.s ?? 35, 28), 45);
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
 * `contrast` off `background` — the building block behind every band and
 * ramp. The solve ends with a fine nudge away from the page so 8-bit hex
 * quantization can never land under the contract.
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
 * lightness solved for `contrast` (default 4.5:1) against the page
 * background. Used for timeline section lines, mindmap strokes, gitGraph
 * commit highlights, and node borders.
 */
export function inkVariant(
  color: string,
  background: string,
  contrast = 4.5,
): string {
  const hsl = hexToHsl(color);
  if (!hsl) return color;
  if (relativeLuminance(background) === null) {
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
 * Label ink that contrasts its fill: the better of near-black / near-white
 * by WCAG contrast ratio (≥ 4.5:1 for the mid-luminance and page-polarity
 * fills the derived palettes produce).
 */
export function contrastInk(color: string): string {
  const againstDark = contrastRatio(color, "#1a1a1a");
  const againstLight = contrastRatio(color, "#f0f0f0");
  if (againstDark === null || againstLight === null) return "#f0f0f0";
  return againstDark >= againstLight ? "#1a1a1a" : "#f0f0f0";
}

/**
 * The `tinted` scheme's uniform box fill: one muted accent-family tint at
 * ~1.55:1 off the page, with an edge solved to clear 3:1 against the page.
 */
export function tintedBox(
  seed: Pick<DiagramSeedTokens, "accent" | "bgPrimary">,
): { fill: string; border: string } {
  const hue = hexToHsl(seed.accent)?.h ?? 0;
  const fill = contrastColor(hue, 30, seed.bgPrimary, 1.55);
  return { fill, border: inkVariant(fill, seed.bgPrimary, 3) };
}

/**
 * Derive the 12-color tinted MARK palette from the theme's accent hue and
 * page background: hues rotate around the accent, saturation stays in the
 * muted 28–45% band, and lightness is solved per color for alternating
 * contrast targets. Returned in spread-series order.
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
 * accent-hued wheel at alternating 1.25:1 / 2.3:1 bands, `quiet` draws
 * theme-tinted grays across `[1.15, 2.5]`. Returned in spread-series order.
 */
export function deriveFillPalette(
  accent: string,
  background: string,
  dark: boolean,
  scheme: DiagramScheme,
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
 * in spread-series order.
 */
export function deriveMarkPalette(
  accent: string,
  background: string,
  dark: boolean,
  scheme: DiagramScheme,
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

/**
 * A monotone ramp solved as a **linear lightness** sweep between two
 * contrast endpoints, never a linear *contrast* sweep: WCAG contrast is a
 * reciprocal of luminance, so equal contrast steps bunch every color at the
 * dark end of the ramp and a discrete consumer sampling the interior (Vega
 * draws ordinal slots from inside a scheme) then gets colors that all look
 * alike. Linear lightness is what ColorBrewer ramps do — `blues` steps are
 * near-even in L* — and the endpoints keep the contrast contracts exactly,
 * since they are solved through {@link contrastColor}.
 */
function monotoneLightnessContrasts(args: {
  hue: number;
  saturation: number;
  background: string;
  minContrast: number;
  maxContrast: number;
  steps: number;
}): number[] {
  const from = contrastColor(
    args.hue,
    args.saturation,
    args.background,
    args.minContrast,
  );
  const to = contrastColor(
    args.hue,
    args.saturation,
    args.background,
    args.maxContrast,
  );
  const fromLightness = hexToHsl(from)!.l;
  const toLightness = hexToHsl(to)!.l;
  const denom = Math.max(args.steps - 1, 1);
  return Array.from({ length: args.steps }, (_, index) => {
    const t = index / denom;
    const lightness = fromLightness + (toLightness - fromLightness) * t;
    return (
      contrastRatio(
        hslToHex(args.hue, args.saturation, lightness),
        args.background,
      ) ?? args.minContrast
    );
  });
}

function monotoneLightnessRamp(args: {
  hue: number;
  hueEnd?: number;
  saturation: number;
  background: string;
  minContrast: number;
  maxContrast: number;
  steps: number;
}): string[] {
  const { hue, saturation, background, minContrast, maxContrast, steps } = args;
  const hueEnd = args.hueEnd ?? hue;
  const contrasts = monotoneLightnessContrasts({
    hue,
    saturation,
    background,
    minContrast,
    maxContrast,
    steps,
  });
  const denom = Math.max(steps - 1, 1);
  return contrasts.map((contrast, index) =>
    contrastColor(
      (hue + (hueEnd - hue) * (index / denom) + 360) % 360,
      saturation,
      background,
      contrast,
    ),
  );
}

/**
 * Monotonic sequential ramp for ordered data (`ordinal` and `ramp` scales).
 * Ends clear `1.3:1` (low value, closest to page) and `7.5:1` (high value,
 * strongest against page) — darker means "more" on light pages and brighter
 * means "more" on dark pages. Never spread-shuffled.
 */
export function deriveSequentialRamp(
  accent: string,
  background: string,
  dark: boolean,
  scheme: DiagramScheme,
  steps = 9,
): string[] {
  return monotoneLightnessRamp({
    hue: accentHueOf(accent, dark),
    saturation: scheme === "tinted" ? accentSaturationOf(accent) : 7,
    background,
    minContrast: 1.3,
    maxContrast: 7.5,
    steps,
  });
}

/**
 * Wide-range monotonic ramp for 2D quantitative `heatmap` (`rect`) grids.
 * Starts near the page surface (`1.08:1` so zero/low cells recede quietly)
 * and sweeps up to `8.0:1`. In `tinted`, rotates hue gently (`+35°` across
 * the sweep, centered on the accent hue) for finer cell-to-cell
 * discrimination across dense grids.
 */
export function deriveHeatmapRamp(
  accent: string,
  background: string,
  dark: boolean,
  scheme: DiagramScheme,
  steps = 9,
): string[] {
  const baseHue = accentHueOf(accent, dark);
  return monotoneLightnessRamp({
    hue: (baseHue - 20 + 360) % 360,
    hueEnd: (baseHue + 15) % 360,
    saturation: scheme === "tinted" ? accentSaturationOf(accent) : 7,
    background,
    minContrast: 1.08,
    maxContrast: 8.0,
    steps,
  });
}

/**
 * Symmetric two-arm `diverging` ramp around a page-neutral midpoint (`1.1:1`
 * off the page so zero = quiet). The negative arm uses the complement hue
 * (`accent + 180°`) and the positive arm uses the `accent` hue (`12%` cool
 * vs warm gray in `quiet`), with identical steps on both sides so equal
 * magnitudes look equally strong.
 */
export function deriveDivergingRamp(
  accent: string,
  background: string,
  dark: boolean,
  scheme: DiagramScheme,
  steps = 9,
): string[] {
  const posHue = accentHueOf(accent, dark);
  const negHue = (posHue + 180) % 360;
  const armSaturation = scheme === "tinted" ? accentSaturationOf(accent) : 12;
  const mid = Math.floor(steps / 2);
  const negativeLength = mid;
  const positiveLength = steps - 1 - mid;
  // One contrast sequence serves both arms, so equal magnitudes on either
  // side of the midpoint measure equally strong — a shared *lightness*
  // sweep would not, because equal lightness is not equal luminance across
  // two hues.
  const contrasts = monotoneLightnessContrasts({
    hue: posHue,
    saturation: armSaturation,
    background,
    minContrast: 1.45,
    maxContrast: 6.8,
    steps: Math.max(negativeLength, positiveLength),
  });
  const pick = (length: number): number[] =>
    Array.from(
      { length },
      (_, index) =>
        contrasts[
          Math.round((index * (contrasts.length - 1)) / Math.max(length - 1, 1))
        ],
    );
  return [
    // Outer end first: the arms' strong colors sit at the ramp's edges.
    ...pick(negativeLength)
      .reverse()
      .map((c) => contrastColor(negHue, armSaturation, background, c)),
    contrastColor(posHue, 5, background, 1.1),
    ...pick(positiveLength).map((c) =>
      contrastColor(posHue, armSaturation, background, c),
    ),
  ];
}

/* ────────────────────── universal DiagramPalette ──────────────────────── */

export interface DiagramPalette {
  polarity: "light" | "dark";
  scheme: DiagramScheme;
  surfaces: {
    page: string;
    box: string;
    boxBorder: string;
    subtle: string;
    border: string;
    ink: string;
    inkMuted: string;
    accent: string;
  };
  scales: {
    categoryFill: string[];
    categoryMark: string[];
    /** Optional named Vega scheme override (`--diagram-category-scheme`). */
    categoryScheme: string | null;
    ordinal: string[];
    ramp: string[];
    heatmap: string[];
    diverging: string[];
  };
}

/**
 * Build the complete universal `DiagramPalette` from a 7-token seed and
 * voice (`quiet` or `tinted`). Optional `overrides` (from
 * {@link readCategoryOverrides}) replace the categorical series slots when
 * a custom App Theme sets `--diagram-category-1..8` or
 * `--diagram-category-scheme`.
 */
export function buildDiagramPalette(
  seed: DiagramSeedTokens,
  dark: boolean,
  scheme: DiagramScheme,
  overrides?: CategoryOverrides | null,
): DiagramPalette {
  const box =
    scheme === "tinted"
      ? tintedBox(seed)
      : { fill: seed.bgSecondary, border: seed.border };
  const derivedFill = deriveFillPalette(
    seed.accent,
    seed.bgPrimary,
    dark,
    scheme,
  );
  const derivedMark = deriveMarkPalette(
    seed.accent,
    seed.bgPrimary,
    dark,
    scheme,
  );
  const sequential = deriveSequentialRamp(
    seed.accent,
    seed.bgPrimary,
    dark,
    scheme,
  );
  return {
    polarity: dark ? "dark" : "light",
    scheme,
    surfaces: {
      page: seed.bgPrimary,
      box: seed.mainBkgOverride ?? box.fill,
      boxBorder: box.border,
      subtle: seed.bgTertiary,
      border: seed.border,
      ink: seed.textPrimary,
      inkMuted: seed.textSecondary,
      accent: seed.accent,
    },
    scales: {
      categoryFill:
        fillCategorySlots(derivedFill, overrides?.colors) ?? derivedFill,
      categoryMark:
        fillCategorySlots(derivedMark, overrides?.colors) ?? derivedMark,
      categoryScheme: overrides?.colors ? null : (overrides?.scheme ?? null),
      ordinal: sequential,
      ramp: sequential,
      heatmap: deriveHeatmapRamp(seed.accent, seed.bgPrimary, dark, scheme),
      diverging: deriveDivergingRamp(seed.accent, seed.bgPrimary, dark, scheme),
    },
  };
}
