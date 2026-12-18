/**
 * App theme → Vega config (plan §7).
 *
 * The color model itself lives in `utils/diagram-colors` (shared with
 * Mermaid and future diagram extensions); this module is the Vega adapter:
 * it resolves the `theme=` choice into a {@link VegaThemeContext} and maps
 * the universal {@link DiagramPalette} onto Vega-Lite's config surface —
 * ink for axes/legends/text marks, and the five `config.range` roles
 * (`category`, `ordinal`, `ramp`, `heatmap`, `diverging`).
 *
 * Token sources (this split is a contract — bugs found by
 * `testing/VegaLite-All.md`):
 *
 * - The **adaptive voices** (`quiet`, `tinted`, and the deprecated `auto`
 *   alias) read live DOM tokens (`#viewer-content`, where the theme CSS is
 *   scoped) so charts follow the app theme, and stay
 *   `background: transparent` so the document background shows through.
 * - **Universal fixed diagram themes** (paper, charcoal, ocean, …) are
 *   self-contained: their own immutable seed, their own painted
 *   background, identical in every app theme and every export.
 * - **Exports with "keep the document's diagram themes" ON** render the
 *   adaptive voices in the theme's LIGHT FORM (the live `--accent` hue on
 *   built-in light skin surfaces) and fixed themes as pinned.
 * - **Exports with that option OFF** flatten every chart — pinned themes
 *   included — to the classic neutral light look (fixed ink, the Tableau
 *   category palette, transparent background): "make this a neutral
 *   document" is absolute.
 *
 * The spec's own `config` still overrides the generated base per-key
 * (`spec.config` beats `opt.config`).
 *
 * Custom themes can steer the categorical palette of the adaptive voices by
 * declaring `--diagram-category-1` … `--diagram-category-8` (or the
 * deprecated `--vega-category-1` … `--vega-category-8`) on
 * `#viewer-content`, and `--diagram-category-scheme: <vega scheme name>`
 * for a named scheme instead of explicit colors.
 */
import {
  buildDiagramPalette,
  FALLBACK_CATEGORY,
  FIXED_DIAGRAM_THEMES,
  isDiagramScheme,
  readCategoryOverrides,
  readViewerSeedTokens,
  resolveFixedDiagramTheme,
  type DiagramPalette,
  type DiagramScheme,
  type FixedDiagramTheme,
} from "$lib/utils/diagram-colors";

export type {
  CategoryOverrides,
  DiagramPalette,
  DiagramScheme,
  DiagramSeedTokens,
  FixedDiagramTheme,
} from "$lib/utils/diagram-colors";

export {
  CATEGORY_HUE_OFFSETS,
  contrastColor,
  contrastInk,
  deriveCategoryPalette,
  deriveFillPalette,
  deriveHeatmapRamp,
  deriveDivergingRamp,
  deriveMarkPalette,
  deriveSequentialRamp,
  FALLBACK_CATEGORY,
  fillCategorySlots,
  inkVariant,
  SERIES_STRIDE,
  spreadSeries,
} from "$lib/utils/diagram-colors";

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

/** Concrete font stack for neutral documents (ODT/DOCX export). */
export const EXPORT_FONT_STACK =
  "Liberation Sans, Arial, Helvetica, sans-serif";

const FALLBACK_FONT_STACK = "Helvetica, Arial, sans-serif";

export interface VegaAppThemeInfo {
  type: "light" | "dark";
  themeId: string;
}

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

/**
 * The document's font for charts in the viewer and the theme-capable
 * typeset PDF. Exports pin {@link EXPORT_FONT_STACK} instead — a standalone
 * SVG cannot resolve `font-family: inherit`.
 */
export function readViewerFont(): string {
  if (
    typeof document === "undefined" ||
    typeof getComputedStyle !== "function"
  ) {
    return FALLBACK_FONT_STACK;
  }
  const host = document.getElementById("viewer-content");
  if (!host) return FALLBACK_FONT_STACK;
  return getComputedStyle(host).fontFamily || FALLBACK_FONT_STACK;
}

/* ─────────────────────────── the neutral look ─────────────────────────── */

/**
 * The classic neutral-document palette: fixed ink, the Tableau category
 * palette, transparent background. Derived from a plain light seed so the
 * sequential/heatmap/diverging roles are neutral too, then the categorical
 * slots are pinned to {@link FALLBACK_CATEGORY} (the look `theme=auto`
 * exports had before schemes existed). Never reads the DOM: a neutral
 * export must not depend on the editor's theme.
 */
function neutralPalette(): DiagramPalette {
  const palette = buildDiagramPalette(
    {
      accent: FALLBACK_CATEGORY[0],
      bgPrimary: "#ffffff",
      bgSecondary: "#ffffff",
      bgTertiary: "#f5f5f5",
      textPrimary: "#333333",
      textSecondary: "#57606a",
      border: "#cccccc",
      mainBkgOverride: null,
    },
    false,
    "tinted",
  );
  return {
    ...palette,
    scales: {
      ...palette.scales,
      categoryFill: [...FALLBACK_CATEGORY],
      categoryMark: [...FALLBACK_CATEGORY],
      categoryScheme: null,
    },
  };
}

/* ────────────────────────── theme resolution ──────────────────────────── */

export interface VegaThemeContext {
  /** Surfaces, ink and the five data-scale roles. */
  palette: DiagramPalette;
  /** Paint `palette.surfaces.page` as the chart background. */
  paintBackground: boolean;
  /**
   * Which categorical band `config.range.category` carries: `fill` for
   * specs whose colored areas are the reading surface (pie/donut `arc`
   * slices, `rect` cell grids with text), `mark` for chart data marks read
   * against the axis scaffolding.
   */
  categoryBand: "fill" | "mark";
  /** Font stack to pin on the chart. */
  font: string;
}

/**
 * Resolve the `theme=` choice (already normalized by
 * `narrowVegaLiteOptions`) into the palette source and background behavior.
 * `categoryBand` is decided by the spec (`chooseCategoryBand`) before this
 * is used — the default here is the mark band.
 */
export function resolveVegaThemeContext(args: {
  theme: DiagramScheme | FixedDiagramTheme;
  variant: "viewer" | "export" | "typst";
  /** Export variant only: the "keep the document's diagram themes" toggle. */
  documentThemes?: boolean;
  /** Fill band for text-bearing colored areas; mark band otherwise. */
  categoryBand?: "fill" | "mark";
}): VegaThemeContext {
  const isExport = args.variant === "export";
  const categoryBand = args.categoryBand ?? "mark";
  // The fully neutral artifact (the export option off) flattens everything,
  // fixed themes included.
  if (isExport && args.documentThemes === false) {
    return {
      palette: neutralPalette(),
      paintBackground: false,
      categoryBand,
      font: EXPORT_FONT_STACK,
    };
  }
  const fixed = resolveFixedDiagramTheme(args.theme, true);
  if (fixed) {
    const spec = FIXED_DIAGRAM_THEMES[fixed];
    return {
      palette: buildDiagramPalette({ ...spec.tokens }, spec.dark, spec.scheme),
      // A fixed theme is self-contained: it paints its own page so the
      // chart stays legible on any document background.
      paintBackground: true,
      categoryBand,
      font: isExport ? EXPORT_FONT_STACK : readViewerFont(),
    };
  }
  // The adaptive voices: live tokens (or the export light form) plus any
  // explicit custom-theme series overrides.
  const scheme: DiagramScheme = isDiagramScheme(args.theme)
    ? args.theme
    : "quiet";
  const dark = !isExport && getVegaAppTheme().type === "dark";
  const lightProjection = isExport;
  const seed = readViewerSeedTokens(dark, lightProjection);
  const palette = buildDiagramPalette(
    seed,
    dark,
    scheme,
    readCategoryOverrides(),
  );
  return {
    palette,
    paintBackground: false,
    categoryBand,
    font: isExport ? EXPORT_FONT_STACK : readViewerFont(),
  };
}

/**
 * Pick the categorical band for a spec: `fill` when the chart's colored
 * areas are the reading surface — `arc` marks (pie/donut slices carry
 * labels) or `rect` cells with `text` marks on them (heat-cell grids with
 * values) — `mark` for everything else (bars, lines, points, areas: data
 * marks read against the axis scaffolding).
 *
 * The spec's own `config`/`scale.range` still wins over the generated
 * base, so authors who want something else can pin it per chart.
 */
export function chooseCategoryBand(spec: unknown): "fill" | "mark" {
  const marks = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const mark = obj.mark;
    if (typeof mark === "string") marks.add(mark);
    else if (mark && typeof mark === "object") {
      const type = (mark as Record<string, unknown>).type;
      if (typeof type === "string") marks.add(type);
    }
    for (const key of [
      "layer",
      "hconcat",
      "vconcat",
      "concat",
      "spec",
      "repeat",
    ]) {
      if (obj[key]) walk(obj[key]);
    }
  };
  walk(spec);
  if (marks.has("arc")) return "fill";
  if (marks.has("rect") && marks.has("text")) return "fill";
  return "mark";
}

/**
 * The Vega config base for a theme. Passed as `opt.config` to
 * `vl.compile` — the spec's own `config` object overrides it per-key.
 *
 * The four non-category roles carry a **scheme object**
 * (`{ scheme: <color array> }`) rather than a bare array: Vega then
 * interpolates the array the way it treats built-in schemes, so a chart
 * with fewer steps than the ramp draws them from across the ramp instead
 * of truncating to its palest slots (pinned by the ramp test in
 * `__tests__/upgrade-contract.test.ts`). `category` stays a bare array on
 * purpose — ordinal scales hand nominal domains their slots in order, so
 * the spread-series neighbor separation holds.
 */
export function buildVegaConfig(
  ctx: VegaThemeContext,
): Record<string, unknown> {
  const { palette } = ctx;
  const fg = palette.surfaces.ink;
  const category =
    ctx.categoryBand === "fill"
      ? palette.scales.categoryFill
      : palette.scales.categoryMark;
  const namedScheme = palette.scales.categoryScheme;
  const categoryRange: unknown = namedScheme
    ? { scheme: namedScheme }
    : category;
  return {
    background: ctx.paintBackground ? palette.surfaces.page : "transparent",
    font: ctx.font,
    range: {
      category: categoryRange,
      ordinal: { scheme: palette.scales.ordinal },
      ramp: { scheme: palette.scales.ramp },
      heatmap: { scheme: palette.scales.heatmap },
      diverging: { scheme: palette.scales.diverging },
    },
    mark: { color: category[0] },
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
