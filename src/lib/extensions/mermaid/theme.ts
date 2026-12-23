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
 *   3. `quiet` (the default): the palette derived from the app theme's CSS
 *      tokens — every theme, including custom ones, supplies those tokens.
 *
 * Options 1 and 2 select either a **stock Mermaid theme, unmodified**, or a
 * **universal fixed diagram theme** (paper, ocean, nord, … from
 * `utils/diagram-colors`) whose immutable 7-token seed drives the same
 * palette pipeline `quiet`/`tinted` use. Stock themes initialize **clean**:
 * the initialize config carries only the label `fontSize` pin, so Mermaid's
 * re-derivation (its `getThemeVariables`) produces the theme exactly as
 * upstream ships it. Parked palette overrides would bleed into that
 * re-derivation (Mermaid merges `configFromInitialize.themeVariables` over
 * the pinned theme), which is why "clean" initialization exists here.
 * Fixed diagram themes need no such care — Mermaid only re-derives
 * REGISTERED theme names, so a parked `base` palette survives it.
 *
 * The legibility repair passes (C4/timeline hard-coded paint, KaTeX glyph
 * paint, sankey blend — see renderer.ts) are NOT part of this module and run
 * for every theme: they fix content that paints invisibly, they are not
 * styling. {@link MermaidThemeResolution.dark} is what tells them which
 * diagrams sit on a dark background.
 */
import {
  CATEGORY_HUE_OFFSETS,
  contrastColor,
  contrastInk,
  deriveFillPalette,
  deriveMarkPalette,
  FALLBACK_SEED_TOKENS,
  fillCategorySlots,
  FIXED_DIAGRAM_THEMES,
  FIXED_DIAGRAM_THEME_NAMES,
  inkVariant,
  isDiagramScheme,
  isFixedDiagramTheme,
  readCategoryOverrides,
  readViewerSeedTokens,
  resolveFixedDiagramTheme,
  tintedBox,
  type AppThemeInfo,
  type DiagramScheme,
  type DiagramSeedTokens,
  type FixedDiagramTheme,
} from "$lib/utils/diagram-colors";
import { hexToHsl } from "$lib/utils/color";

export { contrastInk };
export type { AppThemeInfo };

/** Which Mermaid config / cache family a render belongs to (renderer.ts). */
export type MermaidRenderVariant = "viewer" | "export" | "typst";

/**
 * Light/dark type of the app theme (setTheme's atomic `data-theme`):
 * `"dark"` for dark app themes, `"default"` otherwise. The type lives in
 * `utils/diagram-colors` (one app-theme read for every diagram renderer);
 * this alias keeps Mermaid's vocabulary.
 */
export type AppTheme = AppThemeInfo["type"];

/**
 * The two app-derived color schemes (both follow the selected app theme's
 * tokens — they are two voices for the same theme):
 *
 * - `quiet` — the Tufte-forward default: gray boxes, gray series ramp.
 *   "Don't separate two categories with red vs blue when light gray vs
 *   dark gray does the job."
 * - `tinted` — muted theme-tinted color: uniform accent-family box fills,
 *   the muted categorical wheel for series.
 *
 * The type lives in `utils/diagram-colors` (shared with Vega-Lite and
 * future diagram libraries); this alias keeps Mermaid's vocabulary.
 */
export type AppScheme = DiagramScheme;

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
 * Values of the `theme` fence/directive option: `quiet` (default) and
 * `tinted` are the app-derived schemes ({@link AppScheme}); the universal
 * fixed diagram themes (`paper`, `ocean`, `nord`, … — see
 * `utils/diagram-colors`) are self-contained looks that render identically
 * in every app theme; anything else selects a stock Mermaid theme
 * unmodified. `base` is deliberately not selectable on its own — unseeded
 * it is Mermaid's theming substrate, not a look. `light` is accepted as an
 * alias for the fixed theme `paper` (`dark` stays Mermaid's stock theme,
 * so `charcoal` must be named explicitly). An unset option behaves exactly
 * like `quiet` (the export behavior is the export pipeline's own option —
 * see {@link resolveMermaidTheme}).
 */
export const MERMAID_THEME_OPTION_VALUES = [
  "quiet",
  "tinted",
  ...FIXED_DIAGRAM_THEME_NAMES,
  "light",
  ...STOCK_MERMAID_THEMES.filter((name) => name !== "base"),
] as const;

export type MermaidThemeOption =
  AppScheme | FixedDiagramTheme | "light" | Exclude<StockMermaidTheme, "base">;

/**
 * The universal fixed diagram theme a theme name selects, or `null` for
 * anything else. `allowDarkAlias` is false here: `dark` is one of Mermaid's
 * stock themes and must keep rendering as Mermaid ships it.
 */
function resolveMermaidFixedTheme(name: unknown): FixedDiagramTheme | null {
  return resolveFixedDiagramTheme(name, false);
}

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
   * The active app-derived scheme (`quiet`/`tinted`); `null` for stock
   * themes and for the classic neutral export.
   */
  scheme: AppScheme | null;
  /**
   * Where diagram *category* colors (sankey nodes/links — the one family
   * whose palette lives in the renderer instead of themeVariables) come
   * from: `derived` — the scheme's wheel/ramp,
   * `fixed` — the neutral-document fixed palette (a fully neutral export
   * must not depend on the editor's theme), `stock` — untouched (a stock
   * theme is rendered exactly as Mermaid ships it).
   */
  category: "derived" | "fixed" | "stock";
  /**
   * The theme's LIGHT FORM (exports that keep the document's themes): the
   * accent hue read live from the theme — its color family travels to
   * paper — while surfaces and inks come from the built-in light skin.
   * Print must never solve fills against a dark page: a dark theme exports
   * as its light form, never washed-out grays on white paper.
   */
  lightProjection: boolean;
  /** Dark background: drives the dark-paint repairs and the sankey blend. */
  dark: boolean;
  /**
   * Seed tokens pinned by a universal fixed diagram theme. Absent for the
   * adaptive voices (`quiet`/`tinted`) and stock themes, whose palettes are
   * read from the viewer's live CSS tokens (or the light projection) at
   * render time instead.
   */
  seed?: DiagramSeedTokens;
  /** Identity for the SVG cache key and the initialize key. */
  key: string;
}

export function isDarkMermaidTheme(name: string): boolean {
  return DARK_STOCK_THEMES.has(name as StockMermaidTheme);
}

export function isStockMermaidTheme(name: string): name is StockMermaidTheme {
  return (STOCK_MERMAID_THEMES as readonly string[]).includes(name);
}

export function isAppScheme(name: unknown): name is AppScheme {
  return isDiagramScheme(name);
}

/**
 * Resolve the theme a diagram renders with — see the module docstring for the
 * precedence chain. `themeOption` is the resolved `theme` fence/directive
 * option (`quiet`/`tinted`, a universal fixed diagram theme name, or a stock
 * Mermaid name); anything unrecognized degrades to `quiet`.
 */
export function resolveMermaidTheme(args: {
  themeOption: unknown;
  content: string;
  appTheme: AppThemeInfo;
  variant: MermaidRenderVariant;
  /**
   * Export variant only — the ODT/DOCX "keep the document's diagram
   * themes" option (default on). `true`: each diagram exports as the
   * document resolves it — stock pins as pinned, the schemes (and the
   * implicit quiet) from the fixed light skin. `false`: every diagram,
   * pinned or not, renders in Mermaid's light `default` — a fully neutral
   * artifact.
   */
  documentThemes?: boolean;
}): MermaidThemeResolution {
  const pin = detectNativeThemePin(args.content);
  const option = typeof args.themeOption === "string" ? args.themeOption : "";
  const isExport = args.variant === "export";
  // The fully neutral artifact (the export option off) flattens everything,
  // pins included: "make this a neutral document" is absolute.
  if (isExport && args.documentThemes === false) {
    return {
      theme: "default",
      palette: "clean",
      scheme: null,
      category: "fixed",
      lightProjection: false,
      dark: false,
      key: "neutral",
    };
  }
  // The native pin wins over the `theme` option (Mermaid applies a
  // diagram's own config last).
  const winner = pin ?? (option || null);
  // Stock pins render exactly as Mermaid ships them (clean init — the
  // theme's own derivation must not see a parked palette).
  if (winner && isStockMermaidTheme(winner)) {
    return {
      theme: winner,
      palette: "clean",
      scheme: null,
      category: "stock",
      lightProjection: false,
      dark: isDarkMermaidTheme(winner),
      key: pin ? `pin:${winner}` : `stock:${winner}`,
    };
  }
  // Universal fixed diagram themes: self-contained looks driven by their own
  // immutable seed (never the viewer's live tokens), so the app theme cannot
  // shift them and exports keep the pinned look.
  const fixed = resolveMermaidFixedTheme(winner);
  if (fixed) {
    const spec = FIXED_DIAGRAM_THEMES[fixed];
    return {
      theme: "base",
      palette: "app",
      scheme: spec.scheme,
      category: "derived",
      lightProjection: false,
      dark: spec.dark,
      seed: { ...spec.tokens },
      key: `fixed:${fixed}`,
    };
  }
  // Scheme resolution — the native pin wins over the `theme` option
  // (Mermaid applies a diagram's own config last), the option over the
  // quiet default. A scheme pin needs no clean init: Mermaid only
  // re-derives REGISTERED theme names, so the parked palette survives it.
  const scheme: AppScheme = isAppScheme(winner) ? winner : "quiet";
  const schemeKey = isAppScheme(pin) ? "pin-scheme" : "scheme";
  if (isExport) {
    // The export document with the document's themes kept: the scheme look
    // in the theme's LIGHT FORM (lightProjection — the accent hue from the
    // theme, surfaces/inks from the built-in light skin). The theme
    // identity is part of the cache key: the look follows the theme, so a
    // theme switch must re-render.
    return {
      theme: "base",
      palette: "app",
      scheme,
      category: "derived",
      lightProjection: true,
      dark: false,
      key: `${schemeKey}:${scheme}:print:${args.appTheme.type}:${args.appTheme.themeId}`,
    };
  }
  return {
    theme: "base",
    palette: "app",
    scheme,
    category: "derived",
    lightProjection: false,
    dark: args.appTheme.type === "dark",
    key: `${schemeKey}:${scheme}:${args.appTheme.type}:${args.appTheme.themeId}`,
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
/**
 * A `theme` pin in the diagram source: a stock Mermaid theme (render it
 * exactly as Mermaid ships it), a universal fixed diagram theme (render
 * with its pinned seed), or one of the app-derived schemes (render with
 * that scheme's palette) — same value set as the `theme` fence/directive
 * option, but native-pin precedence.
 */
export type NativeThemePin =
  StockMermaidTheme | AppScheme | FixedDiagramTheme | "light";

export function detectNativeThemePin(content: string): NativeThemePin | null {
  let found: NativeThemePin | null = null;

  const frontMatter = FRONT_MATTER_RE.exec(content)?.[2];
  if (frontMatter) {
    const match = THEME_KEY_RE.exec(frontMatter);
    if (match && isThemePin(match[1])) found = match[1];
  }

  for (const match of content.matchAll(INIT_DIRECTIVE_RE)) {
    const pin = THEME_KEY_RE.exec(match[1])?.[1];
    if (pin && isThemePin(pin)) found = pin;
  }

  return found;
}

function isThemePin(value: string): value is NativeThemePin {
  return (
    isStockMermaidTheme(value) ||
    isAppScheme(value) ||
    value === "light" ||
    isFixedDiagramTheme(value)
  );
}

/* ─────────────────────── app palette derivation ──────────────────────── */

/**
 * Scale color tokens for pie/mindmap (and friends) from the scheme's FILL
 * palette — the hue wheel shared with the Vega-Lite charts' category
 * palette, so chart colors match across diagram types. Mermaid's own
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
 * The seed the palette derives from. `seed` is set when a universal fixed
 * diagram theme pins one (self-contained — never the viewer's live tokens);
 * otherwise it is read from the viewer's CSS (`readViewerSeedTokens`, whose
 * built-in-skin fallbacks and `--mermaid-main-bkg` pin live in
 * `utils/diagram-colors`).
 *
 * Custom themes can steer the derived series colors explicitly with
 * `--diagram-category-1..8` on `#viewer-content` (the shared hook Vega-Lite
 * reads too). Those apply to the adaptive voices only — a fixed theme is
 * self-contained and keeps its own palette.
 */
function seedTokensFor(
  dark: boolean,
  lightProjection: boolean,
  seed?: DiagramSeedTokens,
): { tokens: DiagramSeedTokens; categoryOverride: boolean } {
  if (seed) return { tokens: seed, categoryOverride: false };
  return {
    tokens: readViewerSeedTokens(dark, lightProjection),
    categoryOverride: true,
  };
}

/**
 * The scheme's two palette layers, with any explicit
 * `--diagram-category-1..8` override applied to both (one choice paints
 * every family coherently):
 *
 * - **fills** — large areas, especially the ones carrying text (pie slices,
 *   mindmap boxes, gitGraph commits, journey bars, sankey nodes, C4 roles):
 *   page-polarity colors, light on light themes and dark on dark ones, so
 *   the theme's own label ink stays readable on them.
 * - **marks** — bars, lines and small marks with no text on them (xychart):
 *   middle-contrast colors.
 */
function schemeFillPalette(
  t: DiagramSeedTokens,
  dark: boolean,
  scheme: AppScheme,
  allowOverride: boolean,
): string[] {
  const derived = deriveFillPalette(t.accent, t.bgPrimary, dark, scheme);
  return (
    (allowOverride
      ? fillCategorySlots(derived, readCategoryOverrides().colors)
      : null) ?? derived
  );
}

function schemeMarkPalette(
  t: DiagramSeedTokens,
  dark: boolean,
  scheme: AppScheme,
  allowOverride: boolean,
): string[] {
  const derived = deriveMarkPalette(t.accent, t.bgPrimary, dark, scheme);
  return (
    (allowOverride
      ? fillCategorySlots(derived, readCategoryOverrides().colors)
      : null) ?? derived
  );
}

/**
 * The scheme's FILL palette as a public accessor (the sankey remap in
 * renderer.ts maps d3's hard-coded scheme onto these colors — sankey nodes
 * carry their names, so they are fills, not marks).
 */
export function schemePalette(
  dark: boolean,
  scheme: AppScheme = "quiet",
  lightProjection = false,
  seed?: DiagramSeedTokens,
): string[] {
  const { tokens, categoryOverride } = seedTokensFor(
    dark,
    lightProjection,
    seed,
  );
  return schemeFillPalette(tokens, dark, scheme, categoryOverride);
}

/**
 * The `tinted` scheme's uniform box fill: one muted accent-family tint
 * (the forest-look) at ~1.5:1 off the page, with an edge solved to clear
 * 3:1 against the page (darker on light skins, a lift on dark ones).
 * Lives in `utils/diagram-colors` — shared with Vega-Lite's fills.
 */
export { tintedBox };

/**
 * The `app` palette: `theme: "base"` seeded from the viewer's CSS tokens so
 * every surface, ink and line color of every diagram family follows the app
 * theme — built-in and custom themes alike (see the module docstring).
 * `quiet` paints boxes in the theme's grays with gray series; `tinted`
 * paints one muted accent-family box fill with the muted categorical wheel
 * for series. `base` derives everything else from these seeds
 * (`updateColors()`: shape shades, activation/row/surface tints, …), so the
 * palette stays coherent without enumerating Mermaid's full token surface.
 *
 * `seed` pins the tokens instead of reading the viewer (universal fixed
 * diagram themes).
 */
export function appThemeVariables(
  dark: boolean,
  scheme: AppScheme = "quiet",
  lightProjection = false,
  seed?: DiagramSeedTokens,
): Record<string, unknown> {
  const { tokens: t, categoryOverride } = seedTokensFor(
    dark,
    lightProjection,
    seed,
  );
  const fills = schemeFillPalette(t, dark, scheme, categoryOverride);
  const marks = schemeMarkPalette(t, dark, scheme, categoryOverride);
  const box =
    scheme === "tinted"
      ? tintedBox(t)
      : { fill: t.bgSecondary, border: t.border };
  const nodeFill = t.mainBkgOverride ?? box.fill;
  const vars: Record<string, unknown> = {
    // Surfaces.
    background: t.bgPrimary,
    primaryColor: nodeFill,
    mainBkg: nodeFill,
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
    primaryBorderColor: box.border,
    nodeBorder: box.border,
    clusterBorder: t.border,
    lineColor: t.textSecondary,
    arrowheadColor: t.textSecondary,
    defaultLinkColor: t.textSecondary,
    // Family token gaps — tokens no theme derives (base leaves these
    // undefined or hard-coded): state's composite border, gitGraph's commit
    // line, treemap's leaf/section blocks, packet's byte blocks, and the
    // shared label fallbacks.
    stateBorder: t.border,
    commitLineColor: t.textSecondary,
    archEdgeColor: t.textSecondary,
    archEdgeArrowColor: t.textSecondary,
    // Shared label fallbacks (treemap's label/value text reads these from
    // themeVariables; most families use `labelColor ?? textColor`).
    labelColor: t.textPrimary,
    valueColor: t.textPrimary,
    // Flat fills: the fill color is the theme's, never a gradient blend of
    // border-derived stops. (Overriding `nodeBorder` would flip this off
    // inside base's calculate() anyway — be explicit.)
    useGradient: false,
    // Series fills (pie/mindmap/git/journey) ride the scheme's fill
    // palette — page-polarity areas, spread-drawn so adjacent series stay
    // distinct.
    ...mermaidScaleVariables(fills, t.bgPrimary),
    fillType0: fills[0],
    fillType1: fills[1],
    fillType2: fills[2],
    fillType3: fills[3],
    fillType4: fills[4],
    fillType5: fills[5],
    fillType6: fills[6],
    fillType7: fills[7],
    // The four quadrants share ONE fill: quadrant colors encode nothing
    // unless the author chooses them semantically (per-quadrant overrides
    // stay available through %%{init}%%). Text reads against the fill.
    quadrant1Fill: nodeFill,
    quadrant2Fill: nodeFill,
    quadrant3Fill: nodeFill,
    quadrant4Fill: nodeFill,
    quadrant1TextFill: t.textPrimary,
    quadrant2TextFill: t.textPrimary,
    quadrant3TextFill: t.textPrimary,
    quadrant4TextFill: t.textPrimary,
    quadrantPointFill: marks[0],
    quadrantPointTextFill: t.textPrimary,
    quadrantTitleFill: t.textPrimary,
    quadrantXAxisTextFill: t.textSecondary,
    quadrantYAxisTextFill: t.textSecondary,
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
      plotColorPalette: marks.join(","),
    },
    // treemap and packet read their tokens from NESTED object tokens
    // (their style providers destructure `treemap`/`packet` off the
    // themeVariables object and merge their own upstream defaults —
    // `#efefef` boxes, `black` text). Complete objects, like xyChart.
    treemap: {
      sectionFillColor: t.bgTertiary,
      sectionStrokeColor: t.border,
      leafFillColor: nodeFill,
      leafStrokeColor: box.border,
    },
    packet: {
      blockFillColor: nodeFill,
      blockStrokeColor: box.border,
      startByteColor: t.textPrimary,
      endByteColor: t.textPrimary,
      labelColor: t.textPrimary,
      titleColor: t.textPrimary,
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

/**
 * App-side CSS that reaches paint `themeVariables` cannot: a few families
 * leave shapes unfilled and let them inherit the root rule's text ink —
 * big text-colored slabs (the ishikawa head/label boxes). Box-class rules
 * put those back in the fill band. Stock themes keep upstream's look
 * (clean renders never get this CSS).
 */
export function appThemeCss(
  dark: boolean,
  scheme: AppScheme = "quiet",
  lightProjection = false,
  seed?: DiagramSeedTokens,
): string {
  const { tokens: t } = seedTokensFor(dark, lightProjection, seed);
  const box =
    scheme === "tinted"
      ? tintedBox(t)
      : { fill: t.mainBkgOverride ?? t.bgSecondary, border: t.border };
  return [
    `.ishikawa-head, .ishikawa-label-box { fill: ${box.fill}; stroke: ${box.border}; }`,
    `.ishikawa-arrow { fill: ${t.textSecondary}; stroke: ${t.textSecondary}; }`,
  ].join(" ");
}

/**
 * The C4 palette — the one family whose colors live in the diagram CONFIG
 * (`c4.person_bg_color` and friends, a fixed blue/gray palette upstream,
 * the "same boxes in every theme" report). Scalars replace cleanly in
 * Mermaid's config merge, so the scheme feeds them through `initialize`.
 *
 * Role order follows how the reader reads a C4 diagram (person → system →
 * container → component); `tinted` colors the internal roles from the
 * wheel, `quiet` shades them down the gray ramp, and EXTERNAL roles are
 * grays in both — "external" is C4's own visual grammar and Tufte's
 * de-emphasis rule agrees. Borders clear 3:1 against the page.
 */
export function appC4Variables(
  dark: boolean,
  scheme: AppScheme = "quiet",
  lightProjection = false,
  seed?: DiagramSeedTokens,
): Record<string, string> {
  const { tokens: t } = seedTokensFor(dark, lightProjection, seed);
  const hue =
    hexToHsl(t.accent)?.h ??
    hexToHsl(FALLBACK_SEED_TOKENS[dark ? "dark" : "light"].accent)!.h;
  const saturation = scheme === "tinted" ? 32 : 7;
  // Internal roles take progressively lighter fills from the FILL band
  // (person is read first and carries the most text — the heaviest fill);
  // external roles sit at the band floor and stay gray in both schemes —
  // "external" is C4's own visual grammar and Tufte's de-emphasis rule.
  const internalContrasts = [2.5, 2.15, 1.8, 1.5];
  const externalContrasts = [1.15, 1.2, 1.25, 1.35];
  const roleFill = (slot: number, external: boolean): string =>
    contrastColor(
      hue + (scheme === "tinted" && !external ? CATEGORY_HUE_OFFSETS[slot] : 0),
      external ? 7 : saturation,
      t.bgPrimary,
      external ? externalContrasts[slot] : internalContrasts[slot],
    );
  // [role, slot, has db/queue variants] — mirroring the upstream key set.
  const roles: Array<[string, number, boolean]> = [
    ["person", 0, false],
    ["system", 1, true],
    ["container", 2, true],
    ["component", 3, true],
    ["external_person", 0, false],
    ["external_system", 1, true],
    ["external_container", 2, true],
    ["external_component", 3, true],
  ];
  const vars: Record<string, string> = { rect_border_color: t.border };
  for (const [role, slot, variants] of roles) {
    const external = role.startsWith("external_");
    const fill = roleFill(slot, external);
    for (const suffix of variants ? ["", "_db", "_queue"] : [""]) {
      vars[`${role}${suffix}_bg_color`] = fill;
      vars[`${role}${suffix}_border_color`] = inkVariant(fill, t.bgPrimary, 3);
    }
  }
  return vars;
}
