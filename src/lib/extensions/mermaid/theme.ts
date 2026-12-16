/**
 * The Mermaid theme contract — one module that decides *which* Mermaid theme
 * a diagram renders with and *which palette* feeds it. (Palette derivation,
 * stock-theme selection and native `config.theme` pins all resolve here;
 * `renderer.ts` only turns the resolution into a `mermaid.initialize` config
 * and a cache key. See .agents/guides/math-mermaid.md, "Mermaid Theme
 * Contract".)
 *
 * Resolution order (later wins — matches Mermaid's own config merge, which
 * always applies a diagram's frontmatter/`%%{init: …}%%` theme pin on top of
 * whatever the site was initialized with):
 *
 *   1. A native pin in the diagram source (`config.theme` in YAML
 *      frontmatter, `theme` in an `%%{init: …}%%` directive).
 *   2. The `theme` fence/directive option (`{theme=forest}` on the fence,
 *      `<!-- mermaid: theme=forest -->` for the rest of the document).
 *   3. `app` (the default): the base theme derived from the app theme's CSS
 *      tokens — every theme, including custom ones, supplies those tokens.
 *
 * Options 1 and 2 select a **stock Mermaid theme, unmodified** — the
 * initialize config carries only the label `fontSize` pin, so Mermaid's
 * re-derivation (its `getThemeVariables`) produces the theme exactly as
 * upstream ships it. Parked palette overrides would bleed into that
 * re-derivation (Mermaid merges `configFromInitialize.themeVariables` over
 * the pinned theme), which is why "clean" initialization exists here.
 *
 * The legibility repair passes (C4/timeline hard-coded paint, KaTeX glyph
 * paint, sankey blend — see renderer.ts) are NOT part of this module and run
 * for every theme: they fix content that paints invisibly, they are not
 * styling. {@link MermaidThemeResolution.dark} is what tells them which
 * diagrams sit on a dark background.
 */
import { inkVariant, readCategoryPalette } from "../vega-lite/theme-config";
import { contrastRatio } from "$lib/utils/color";

/** Which Mermaid config / cache family a render belongs to (renderer.ts). */
export type MermaidRenderVariant = "viewer" | "export" | "typst";

/** Light/dark type of the app theme (setTheme's atomic `data-theme`). */
export type AppTheme = "default" | "dark";

export interface AppThemeInfo {
  type: AppTheme;
  themeId: string;
}

/**
 * Every theme name Mermaid 12 registers (its `themes` map). `base` is the
 * theming substrate: `getThemeVariables()` derives a full palette from a few
 * seed colors — what the `app` mode below builds on. Kept in sync by the
 * stock-theme registration test in __tests__/theme.test.ts.
 */
export const STOCK_MERMAID_THEMES = [
  "base",
  "default",
  "dark",
  "forest",
  "neutral",
  "neo",
  "neo-dark",
  "redux",
  "redux-dark",
  "redux-color",
  "redux-dark-color",
] as const;

export type StockMermaidTheme = (typeof STOCK_MERMAID_THEMES)[number];

/**
 * Stock themes with dark palettes — they paint light ink, so the dark-only
 * legibility repairs apply when one is selected. Every other stock theme is
 * light-on-light.
 */
const DARK_STOCK_THEMES: ReadonlySet<StockMermaidTheme> = new Set([
  "dark",
  "neo-dark",
  "redux-dark",
  "redux-dark-color",
]);

/**
 * Values of the `theme` fence/directive option: `app` follows the app theme
 * (the base theme below), anything else selects a stock Mermaid theme.
 * `base` is deliberately not selectable on its own — unseeded it is Mermaid's
 * theming substrate, not a look; `app` is the seeded base.
 */
export const MERMAID_THEME_OPTION_VALUES = [
  "app",
  ...STOCK_MERMAID_THEMES.filter((name) => name !== "base"),
] as const;

export type MermaidThemeOption = "app" | Exclude<StockMermaidTheme, "base">;

export interface MermaidThemeResolution {
  /** The `theme` value for `mermaid.initialize`. */
  theme: StockMermaidTheme;
  /**
   * `app`: `themeVariables` carry the palette derived from the app theme
   * (via {@link appThemeVariables}). `clean`: only the pinned label
   * `fontSize` — stock themes must stay byte-for-byte upstream.
   */
  palette: "app" | "clean";
  /**
   * Where diagram *category* colors (sankey nodes/links — the one family
   * whose palette lives in the renderer instead of themeVariables) come
   * from: `derived` — the theme-derived categorical wheel,
   * `fixed` — the neutral-document fixed palette (exports must not depend
   * on the editor's theme), `stock` — untouched (a stock theme is rendered
   * exactly as Mermaid ships it).
   */
  category: "derived" | "fixed" | "stock";
  /** Dark background: drives the dark-paint repairs and the sankey blend. */
  dark: boolean;
  /** Identity for the SVG cache key and the initialize key. */
  key: string;
}

export function isDarkMermaidTheme(name: string): boolean {
  return DARK_STOCK_THEMES.has(name as StockMermaidTheme);
}

export function isStockMermaidTheme(name: string): name is StockMermaidTheme {
  return (STOCK_MERMAID_THEMES as readonly string[]).includes(name);
}

export function isMermaidThemeOption(name: string): name is MermaidThemeOption {
  return (MERMAID_THEME_OPTION_VALUES as readonly string[]).includes(name);
}

/**
 * Resolve the theme a diagram renders with — see the module docstring for the
 * precedence chain. `themeOption` is the resolved `theme` fence/directive
 * option ("app" or a stock name); anything unrecognized degrades to "app".
 */
export function resolveMermaidTheme(args: {
  themeOption: unknown;
  content: string;
  appTheme: AppThemeInfo;
  variant: MermaidRenderVariant;
}): MermaidThemeResolution {
  const pin = detectNativeThemePin(args.content);
  if (pin) {
    return {
      theme: pin,
      palette: "clean",
      category: "stock",
      dark: isDarkMermaidTheme(pin),
      key: `pin:${pin}`,
    };
  }
  const option =
    typeof args.themeOption === "string" &&
    isMermaidThemeOption(args.themeOption)
      ? args.themeOption
      : "app";
  if (option !== "app") {
    return {
      theme: option,
      palette: "clean",
      category: "stock",
      dark: isDarkMermaidTheme(option),
      key: `stock:${option}`,
    };
  }
  // The neutral export document: the app theme must never leak into an
  // ODT/DOCX export, so `app` degrades to Mermaid's light default there
  // (the same neutral-document contract as the hardcoded light hljs palette
  // in export/odt/highlight.ts). The viewer, HTML export and the typeset PDF
  // are theme-capable and get the derived base palette.
  if (args.variant === "export") {
    return {
      theme: "default",
      palette: "clean",
      category: "fixed",
      dark: false,
      key: "neutral",
    };
  }
  return {
    theme: "base",
    palette: "app",
    category: "derived",
    dark: args.appTheme.type === "dark",
    key: `app:${args.appTheme.type}:${args.appTheme.themeId}`,
  };
}

/* ─────────────────────── native config.theme pins ─────────────────────── */

/**
 * YAML frontmatter block (Mermaid strips the same shape before diagram-type
 * detection — see renderer.ts's FRONT_MATTER_REGEX) and `%%{init: …}%%`
 * payloads are where Mermaid itself accepts a `theme` key.
 */
const FRONT_MATTER_RE =
  /^([^\S\n\r]*)-{3}\s*[\n\r](.*?)[\n\r]\1-{3}\s*[\n\r]+/s;
const INIT_DIRECTIVE_RE = /%%\{init:\s*((?:(?!}%%)[\s\S])*?)\}%%/g;
/** `theme: forest`, `"theme": "forest"`, `'theme':'forest'` — line/entry start. */
const THEME_KEY_RE =
  /(?:^|[\n{,])\s*["']?theme["']?\s*:\s*["']?([A-Za-z][\w-]*)/;

/**
 * The stock theme a diagram pins for itself (`config.theme` in frontmatter or
 * `theme` in an `%%{init: …}%%` directive), or `null` when it pins nothing we
 * recognize. The last pin in the source wins (matching Mermaid's "later
 * layers win" config merge); a `theme` key whose value is not a registered
 * theme name is ignored — Mermaid drops those too.
 *
 * False negatives degrade gracefully: the pin then recomputes its theme over
 * our palette instead of its own (a stock theme with app-colored surface
 * tokens), never an unrenderable diagram.
 */
export function detectNativeThemePin(
  content: string,
): StockMermaidTheme | null {
  let found: StockMermaidTheme | null = null;

  const frontMatter = FRONT_MATTER_RE.exec(content)?.[2];
  if (frontMatter) {
    const match = THEME_KEY_RE.exec(frontMatter);
    if (match && isStockMermaidTheme(match[1])) found = match[1];
  }

  for (const match of content.matchAll(INIT_DIRECTIVE_RE)) {
    const pin = THEME_KEY_RE.exec(match[1])?.[1];
    if (pin && isStockMermaidTheme(pin)) found = pin;
  }

  return found;
}

/* ─────────────────────── app palette derivation ──────────────────────── */

/**
 * Label ink that contrasts its fill: the better of near-black / near-white
 * by WCAG contrast ratio (≥ 4.5:1 for the mid-luminance fills the derived
 * palette uses — see vega-lite/theme-config's `deriveCategoryPalette`).
 * Used for scale-label ink so pie/mindmap labels contrast their slice.
 * Unparseable fills fall back to the light ink.
 */
export function contrastInk(color: string): string {
  const againstDark = contrastRatio(color, "#1a1a1a");
  const againstLight = contrastRatio(color, "#f0f0f0");
  if (againstDark === null || againstLight === null) return "#f0f0f0";
  return againstDark >= againstLight ? "#1a1a1a" : "#f0f0f0";
}

/**
 * Scale color tokens for pie/mindmap (and friends) from the app's
 * categorical palette (`--vega-category-1..8` — the same tokens the Vega-Lite
 * charts use, so chart colors match across diagram types). Mermaid's own
 * palettes fill every unmapped scale token with the theme's shape colors —
 * the "black boxes / dark purple pie" look on dark backgrounds. Label ink
 * contrasts its fill; the `*Inv` "ink" slots carry page-contrast variants of
 * each color (timeline section lines, mindmap strokes, gitGraph commit
 * highlights paint on the page — Mermaid's `invert()` derivation keeps the
 * luminance and sank those lines into light backgrounds).
 */
export function mermaidScaleVariables(
  cats: string[],
  background: string,
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (let i = 0; i < 12; i++) {
    const fill = cats[i % cats.length];
    vars[`cScale${i}`] = fill;
    vars[`cScaleLabel${i}`] = contrastInk(fill);
    vars[`cScaleInv${i}`] = inkVariant(fill, background);
    vars[`pie${i + 1}`] = fill;
  }
  // gitGraph branches and journey's actor/legend slots carry their own
  // per-index tokens — same wheel, same ink rule.
  for (let i = 0; i < 8; i++) {
    const fill = cats[i % cats.length];
    vars[`git${i}`] = fill;
    vars[`gitBranchLabel${i}`] = contrastInk(fill);
    vars[`gitInv${i}`] = inkVariant(fill, background);
  }
  for (let i = 0; i < 6; i++) {
    vars[`actor${i}`] = cats[i % cats.length];
  }
  // Slices separate by the page showing through, not black hairlines.
  vars.pieStrokeColor = "none";
  vars.pieOuterStrokeColor = "none";
  vars.pieOpacity = "1";
  return vars;
}

/**
 * The viewer tokens the palette derives from, per skin. Values mirror the
 * built-in skins in app.css (the dark skin is `:root`, the light skin
 * `[data-theme="light"]`) and are what a custom theme falls back to for
 * every token it does not set.
 */
const FALLBACK_TOKENS: Record<
  AppTheme,
  {
    bgPrimary: string;
    bgSecondary: string;
    bgTertiary: string;
    textPrimary: string;
    textSecondary: string;
    border: string;
  }
> = {
  default: {
    bgPrimary: "#fafafa",
    bgSecondary: "#ffffff",
    bgTertiary: "#f5f5f5",
    textPrimary: "#2d2d2d",
    textSecondary: "#6b7280",
    border: "#e5e7eb",
  },
  dark: {
    bgPrimary: "#15171c",
    bgSecondary: "#1c1f26",
    bgTertiary: "#262a33",
    textPrimary: "#eaeaea",
    textSecondary: "#9aa4b2",
    border: "#2f343e",
  },
};

interface ViewerTokens {
  bgPrimary: string;
  bgSecondary: string;
  bgTertiary: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  /** `--mermaid-main-bkg` (custom-theme override) or the secondary surface. */
  mainBkg: string;
}

/**
 * Read the theme's CSS tokens from the live viewer (`#viewer-content`, where
 * theme CSS is scoped — custom themes included). Missing tokens fall back to
 * the built-in skin, same as vega-lite's `readCategoryPalette`.
 */
function readViewerTokens(dark: boolean): ViewerTokens {
  const fallback = FALLBACK_TOKENS[dark ? "dark" : "default"];
  const tokens: ViewerTokens = { ...fallback, mainBkg: fallback.bgSecondary };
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
  tokens.bgPrimary = read("--bg-primary", fallback.bgPrimary);
  tokens.bgSecondary = read("--bg-secondary", fallback.bgSecondary);
  tokens.bgTertiary = read("--bg-tertiary", fallback.bgTertiary);
  tokens.textPrimary = read("--text-primary", fallback.textPrimary);
  tokens.textSecondary = read("--text-secondary", fallback.textSecondary);
  tokens.border = read("--border", fallback.border);
  // The custom-theme escape hatch (kept from the pre-base-theme days):
  // `--mermaid-main-bkg` pins the node fill regardless of derivation.
  tokens.mainBkg = read("--mermaid-main-bkg", tokens.bgSecondary);
  return tokens;
}

/**
 * The `app` palette: `theme: "base"` seeded from the viewer's CSS tokens so
 * every surface, ink and line color of every diagram family follows the app
 * theme — built-in and custom themes alike (see the module docstring).
 *
 * `base` derives everything else from these seeds (`updateColors()`: shape
 * shades, activation/row/surface tints, …), so the palette stays coherent
 * without enumerating Mermaid's full token surface. The dark shim below
 * covers the handful of base derivations that are literal light-mode colors
 * regardless of `darkMode` (they would paint white boxes on dark themes).
 */
export function appThemeVariables(dark: boolean): Record<string, unknown> {
  const t = readViewerTokens(dark);
  const cats = readCategoryPalette();
  const vars: Record<string, unknown> = {
    // Surfaces.
    background: t.bgPrimary,
    primaryColor: t.mainBkg,
    mainBkg: t.mainBkg,
    clusterBkg: t.bgTertiary,
    edgeLabelBackground: t.bgTertiary,
    noteBkgColor: t.bgTertiary,
    // Base derives these as literal light values whatever the skin is —
    // white table rows / alt sections on any page. Surface tokens instead.
    altSectionBkgColor: t.bgTertiary,
    excludeBkgColor: t.bgTertiary,
    attributeBackgroundColorOdd: t.bgTertiary,
    attributeBackgroundColorEven: t.bgSecondary,
    // Ink.
    textColor: t.textPrimary,
    primaryTextColor: t.textPrimary,
    nodeTextColor: t.textPrimary,
    noteTextColor: t.textPrimary,
    titleColor: t.textPrimary,
    // Lines and borders.
    primaryBorderColor: t.border,
    nodeBorder: t.border,
    clusterBorder: t.border,
    lineColor: t.textSecondary,
    arrowheadColor: t.textSecondary,
    defaultLinkColor: t.textSecondary,
    // Family token gaps — tokens no theme derives (base leaves these
    // undefined or hard-coded): state's composite border, gitGraph's commit
    // line, the fishbone (ishikawa) blocks, packet's byte blocks, and the
    // shared label fallbacks.
    stateBorder: t.border,
    commitLineColor: t.textSecondary,
    archEdgeColor: t.textSecondary,
    archEdgeArrowColor: t.textSecondary,
    labelColor: t.textPrimary,
    leafFillColor: t.mainBkg,
    leafStrokeColor: t.border,
    sectionFillColor: t.bgTertiary,
    sectionStrokeColor: t.border,
    valueColor: t.textPrimary,
    blockFillColor: t.mainBkg,
    blockStrokeColor: t.border,
    startByteColor: t.textPrimary,
    endByteColor: t.textPrimary,
    // Flat fills: the fill color is the theme's, never a gradient blend of
    // border-derived stops. (Overriding `nodeBorder` would flip this off
    // inside base's calculate() anyway — be explicit.)
    useGradient: false,
    // Scale/pie/git colors from the shared categorical palette.
    ...mermaidScaleVariables(cats, t.bgPrimary),
    // xychart's series palette rides the `xyChart` object token — its
    // fallback is a fixed 10-color palette upstream. Pass the COMPLETE
    // object: Mermaid's calculate() re-applies overrides after deriving, so
    // a partial object would clobber every derived key with `undefined`.
    xyChart: {
      backgroundColor: t.bgPrimary,
      titleColor: t.textPrimary,
      dataLabelColor: t.textPrimary,
      legendTextColor: t.textPrimary,
      xAxisTitleColor: t.textPrimary,
      xAxisLabelColor: t.textSecondary,
      xAxisTickColor: t.textSecondary,
      xAxisLineColor: t.textSecondary,
      yAxisTitleColor: t.textPrimary,
      yAxisLabelColor: t.textSecondary,
      yAxisTickColor: t.textSecondary,
      yAxisLineColor: t.textSecondary,
      plotColorPalette: cats.join(","),
    },
    // Radar's grid/axis paint rides the `radar` object token (its
    // graticule falls back to a fixed `#DEDEDE` upstream) — complete object,
    // for the same calculate() reason as xyChart above.
    radar: {
      axisColor: t.textSecondary,
      axisStrokeWidth: 2,
      axisLabelFontSize: 12,
      curveOpacity: 0.5,
      curveStrokeWidth: 2,
      graticuleColor: t.border,
      graticuleStrokeWidth: 1,
      graticuleOpacity: 0.3,
      legendBoxSize: 12,
      legendFontSize: 12,
    },
  };
  if (dark) {
    // Mermaid derives `tertiaryColor` at ~5% lightness for dark shapes
    // (near-black — invisible on dark backgrounds). The theme's visible
    // dark surface instead — derived, so custom dark themes stay coherent
    // (its derived twin `tertiaryTextColor` follows it).
    vars.tertiaryColor = t.bgTertiary;
    // Base's derivation branches (row shades, scale peers, …) pick the dark
    // variants for the tokens we do not set explicitly.
    vars.darkMode = true;
  }
  return vars;
}
