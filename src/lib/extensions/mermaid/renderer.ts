import type { MermaidConfig } from "mermaid";
import {
  extractBraceAttrs,
  parseAttrString,
  validateExplicitFenceOptions,
} from "../fence-options";
import { getDirectiveState } from "../directives";
import { mergeOptions } from "../directive-merge";
import type { FenceOptionSchema } from "../types";
import { ensureConstructableStylesheet } from "./css-stylesheet-shim";
import { withZoomNormalizedLabelMeasurement } from "./fo-measure";
import { escapeHtml } from "$lib/utils/escape";
import { VIEWER_CONTENT_MAX_WIDTH_PX } from "$lib/constants/layout";
import { MERMAID_FONT_SIZE } from "./styles";
import {
  appC4Variables,
  appThemeCss,
  appThemeVariables,
  resolveMermaidTheme,
  schemePalette,
  type AppTheme,
  type AppThemeInfo,
  type MermaidRenderVariant,
  type MermaidThemeResolution,
} from "./theme";
import { FALLBACK_CATEGORY } from "$lib/utils/diagram-colors";
import { normalizeSvgTextOffsets } from "./text-offsets";
import { clampNegativeStrokeWidths } from "./svg-css";
import { bakeSvgTextStyles } from "$lib/export/svg-fonts";
import { materializeSvgPaint } from "./svg-paint";
import { pinLabelInkFloor, pinLabelMathPaint } from "./label-paint";
import { convertForeignObjectLabels } from "./fo-labels";
import { rasterizeMermaidLabelMath } from "./math-labels";
import { rewriteIdSelectors } from "$lib/utils/css-id-rewrite";
import { currentZoom } from "$lib/stores/zoom.svelte";

type MermaidModule = typeof import("mermaid");
export type { AppThemeInfo } from "./theme";
/**
 * Which Mermaid config / cache family a render belongs to. The viewer
 * inherits the page font and uses HTML labels; export must stand alone
 * in LibreOffice, usvg, and SVG-as-image, which drop `foreignObject`
 * and cannot resolve `font-family: inherit`. (A former "print" variant
 * served the webview print clone; Phase 2 of the Typst PDF migration
 * retired it with the print stack.)
 */
type RenderVariant = MermaidRenderVariant;

let mermaidModule: MermaidModule | null = null;
let initialized = false;
let lastInitKey = "";
let nextRenderId = 0;
let nextWrapperId = 0;
let preRenderQueue: Promise<void> = Promise.resolve();

const ERROR = "ERROR";

/**
 * `MERMAID_OPTIONS_SCHEMA.maxWidth`'s default / fallback. Keep in sync with
 * the schema (schema.ts) — it is what an unresolvable `maxWidth` degrades to.
 */
const DEFAULT_MAX_WIDTH_PX = 800;

/**
 * Fallback for {@link viewerColumnWidth} — the Viewer content column's
 * `max-width`.
 */
const VIEWER_COLUMN_FALLBACK_PX = VIEWER_CONTENT_MAX_WIDTH_PX;

/**
 * Concrete font stack for exported SVGs. Mermaid's own default stack,
 * kept unquoted-with-single-quotes so the same string works both in CSS
 * and as a `font-family="…"` presentation attribute. The trailing
 * `sans-serif` generic resolves on every platform via fontdb/LO font
 * substitution even when the named faces are missing.
 */
const EXPORT_FONT_FAMILY = "'trebuchet ms', verdana, arial, sans-serif";

/**
 * Fallback ink for captured label math in exported SVGs (see
 * {@link themeTextColorFromSvg}): the export variant always renders with
 * Mermaid's light "default" theme, whose `textColor` is `#333` — the ink
 * every exported `<text>` label paints with.
 */
const EXPORT_LABEL_INK = "#333";

// Cache only the raw SVG. Alignment is applied when the wrapper is rendered,
// so changing it never duplicates Mermaid work. The *render width* is part of
// the cache key for container-sized diagrams (gantt lays its geometry out for
// exactly that width — see diagramRenderWidth), so a sizing change re-renders
// those and only those.
const svgCache = new Map<string, string>();

function getAppTheme(): AppThemeInfo {
  // Read from DOM to avoid circular dependency with viewer store.
  if (typeof document !== "undefined") {
    const type: AppTheme =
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
 * The width the viewer's content column resolves to — the `100%` that caps a
 * `.mermaid-block` host (`.mermaid-block { width: min(var(--mermaid-max-width),
 * 100%) }`). Read from the live element so custom themes that change
 * `#viewer-content`'s max-width still get diagrams built for the right width;
 * falls back to the built-in default when the element or value is missing.
 *
 * Uses the *maximum* column width (the computed `max-width`), never the
 * current element width: a narrow window scales every diagram down
 * responsively, but exports and prints must not depend on window size.
 */
function viewerColumnWidth(): number {
  if (typeof document === "undefined") return VIEWER_COLUMN_FALLBACK_PX;
  const viewerEl = document.getElementById("viewer-content");
  if (!viewerEl) return VIEWER_COLUMN_FALLBACK_PX;
  const maxWidth = parseFloat(getComputedStyle(viewerEl).maxWidth);
  return Number.isFinite(maxWidth) ? maxWidth : VIEWER_COLUMN_FALLBACK_PX;
}

/**
 * The width a diagram's host box displays at — and therefore the width
 * Mermaid must lay the diagram out for (`gantt.useWidth`).
 *
 * Mermaid's gantt renderer is the only diagram family whose coordinate system
 * is NOT derived from content bounds: it spans the timeline across the render
 * container (`w = elem.parentElement.offsetWidth` in its renderer) and draws
 * its 11px fonts in that space. Rendering into Mermaid's body-level temp
 * container therefore built every gantt for the full window width, and the
 * `.mermaid-block` host then shrank it — text and all — by
 * `hostWidth / windowWidth` (an 11px label rendered at ~4px on a 1920px
 * window). Pinning `gantt.useWidth` to the display width makes gantt render
 * 1:1 like every other family. Other families ignore the value.
 *
 * With `fitToWidth: false` ("natural size, scrollable") the natural size of a
 * gantt is the requested `maxWidth` — the diagram has no intrinsic width — so
 * it is built for that and the host scrolls when it exceeds the column. This
 * mirrors `computeMermaidFrameDims` in `export/odt/dimensions.ts`, which models the
 * same host sizing for ODT frames.
 *
 * @param options - Resolved host options (`maxWidth`, `fitToWidth`), i.e.
 * defaults already merged in by the schema merge.
 */
export function diagramRenderWidth(options: Record<string, unknown>): number {
  const maxWidthValue = Number(options.maxWidth);
  const maxWidth = Number.isFinite(maxWidthValue)
    ? maxWidthValue
    : DEFAULT_MAX_WIDTH_PX;
  if (options.fitToWidth === false) return maxWidth;
  return Math.min(maxWidth, viewerColumnWidth());
}

/**
 * Preprocessing that mirrors Mermaid's own diagram-type detection
 * (`src/diagram-api/regexes.ts` in the Mermaid bundle): YAML frontmatter and
 * `%%{init: …}%%` directives are stripped before the leading keyword is
 * matched. Kept in sync by the `mermaid.detectType` agreement test in
 * __tests__/upgrade-contract.test.ts.
 */
const FRONT_MATTER_REGEX =
  /^([^\S\n\r]*)-{3}\s*[\n\r](.*?)[\n\r]\1-{3}\s*[\n\r]+/s;
const DIRECTIVE_REGEX =
  /%{2}{\s*(?:(\w+)\s*:|(\w+))\s*(?:(\w+)|((?:(?!}%{2}).|\r?\n)*))?\s*(?:}%{2})?/gi;
const LEADING_COMMENT_REGEX = /^(?:\s*%%[^\n]*(?:\n|$))*/;

/**
 * Whether a diagram's geometry is laid out for the width it is rendered at —
 * i.e. gantt, whose detector is `^\s*gantt` after the preprocessing above.
 *
 * Such diagrams must be rebuilt when the render width changes, so the width
 * belongs in their cache key. Every other family derives its coordinate
 * system from content bounds and keeps the width-independent key, so host
 * layout changes still never duplicate Mermaid work.
 */
export function isContainerSizedDiagram(content: string): boolean {
  const body = content
    .replace(FRONT_MATTER_REGEX, "")
    .replace(DIRECTIVE_REGEX, "")
    .replace(LEADING_COMMENT_REGEX, "");
  return /^\s*gantt/.test(body);
}

/**
 * Build the cache key from the diagram source, resolved theme identity,
 * render variant, and render width. The variant is part of the key because
 * viewer and export SVGs have different label structure (foreignObject vs
 * `<text>`) and must never be reused across pipelines. The theme key (see
 * {@link MermaidThemeResolution.key}) covers the app-theme-derived palette,
 * stock-theme options and native `config.theme` pins alike — a theme change
 * must always re-render. The render width is part of it only for
 * container-sized diagrams (see {@link isContainerSizedDiagram}), which bake
 * it into their geometry — pre-render pass and fence renderer must agree on
 * it or the fence lookup turns into an error block. Mermaid's own frontmatter
 * remains in `content`, so Mermaid can apply native config after this
 * extension initializes the site theme.
 */
function cacheKey(
  content: string,
  themeKey: string,
  renderWidth: number,
  variant: RenderVariant = "viewer",
): string {
  return JSON.stringify([
    themeKey,
    variant,
    isContainerSizedDiagram(content) ? renderWidth : null,
    content,
  ]);
}

async function ensureLoaded(): Promise<MermaidModule> {
  if (!mermaidModule) {
    // Must run before Mermaid's first render: it builds every diagram's CSS
    // with `new CSSStyleSheet()`, which older WebKit (WKWebView on
    // macOS <= 13.2 / iOS <= 16.4) rejects with "Illegal constructor".
    ensureConstructableStylesheet();
    mermaidModule = await import("mermaid");
  }
  return mermaidModule;
}

/**
 * Ensure KaTeX's web fonts are applied before a render measures its label
 * math. Mermaid bakes label boxes during `mermaid.render`, and the fonts
 * load lazily: without this, the boxes are fallback-sized while
 * math-labels.ts (and fo-labels.ts) later measure and rasterize the same
 * formulas at their real size, so the images overflow their slots. Only
 * `$$…$$` content can contain KaTeX labels.
 */
async function awaitLabelFonts(content: string): Promise<void> {
  if (!content.includes("$$")) return;
  const { ensureMathFontsLoaded } = await import("$lib/export/math-render");
  await ensureMathFontsLoaded();
}

/**
 * Initialize (or re-initialize) Mermaid for a render variant, from the
 * diagram's resolved theme ({@link MermaidThemeResolution} — theme.ts owns
 * the resolution; this only turns it into a config).
 *
 * Every config pins `themeVariables.fontSize` to {@link MERMAID_FONT_SIZE},
 * matching the static `font-size` MERMAID_STYLES puts on `<foreignObject>`
 * label roots. Mermaid derives its diagram root rule from that value while
 * the stylesheet rule is what label measurement sees before the injected
 * stylesheet resolves; keeping both on one constant is what stops labels from
 * being clipped (see the rule comment in styles.ts). Mermaid 12 ignores the
 * top-level `fontSize` config key for this, so `themeVariables` is the lever.
 *
 * Theme palette: `app` resolutions seed `themeVariables` with the palette
 * derived from the app theme's CSS tokens ({@link appThemeVariables}) — or
 * from a universal fixed diagram theme's pinned seed — on top of Mermaid's
 * `base` theme; `clean` resolutions (stock themes, the neutral export) pass
 * ONLY the fontSize pin — Mermaid re-derives the pinned theme's own palette
 * from `configFromInitialize.themeVariables`, so any parked override would
 * bleed into a stock theme.
 *
 * Always pins `gantt.useWidth` to the diagram's render width
 * ({@link diagramRenderWidth}) so gantt charts are laid out for the width
 * their host displays them at instead of the body-level temp container's
 * width — the reason gantt text used to shrink with the window. The value is
 * part of {@link lastInitKey} so a width change re-initializes Mermaid.
 *
 * The export and print variants render `htmlLabels: true` — the same label
 * layout the viewer shows — and `convertForeignObjectLabels` rewrites the
 * `<foreignObject>` labels into measured SVG text afterwards. That is the
 * only way to get labels that survive standalone-SVG consumers without
 * falling back to Mermaid's mispositioned text-label dialect.
 */
async function ensureInitialized(
  mod: MermaidModule,
  resolution: MermaidThemeResolution,
  variant: RenderVariant = "viewer",
  renderWidth: number = VIEWER_COLUMN_FALLBACK_PX,
): Promise<void> {
  const key = `${variant}:${resolution.key}:${renderWidth}`;
  if (initialized && lastInitKey === key) return;
  // The *export family* (export, typst) renders standalone SVGs — concrete
  // font stack, labels converted from HTML to `<text>` (fo-labels.ts).
  // Theme-awareness is decided per diagram by the resolution (theme.ts): the
  // export document resolves the schemes per its "keep the document's
  // themes" option (fixed light skin or Mermaid's neutral default), the
  // typeset PDF is theme-capable (plan §5.5), and stock themes are honored
  // everywhere.
  const standalone = variant === "export" || variant === "typst";
  const config: MermaidConfig = {
    startOnLoad: false,
    theme: resolution.theme as MermaidConfig["theme"],
    securityLevel: "strict",
    fontFamily: standalone ? EXPORT_FONT_FAMILY : "inherit",
    htmlLabels: true,
    // KaTeX labels must survive the conversion as rendered output:
    // `forceLegacyMathML` makes Mermaid emit KaTeX HTML (which
    // html2canvas can capture) instead of bare MathML.
    ...({ forceLegacyMathML: true } as MermaidConfig),
    suppressErrorRendering: true,
    // Deterministic output: node ids are date-based and the neo/hand-drawn
    // shape paths run through roughjs with a random seed by default — both
    // churn every re-render of identical content. That is invisible in the
    // viewer (the render cache keys on content) but rewrites checked-in
    // files (docs/*.html) on every rebuild. `handDrawnSeed: 0` means
    // "random" upstream, so pin a real value; `deterministicIDSeed` bases
    // ids on this string instead of the per-run number iterator.
    deterministicIds: true,
    deterministicIDSeed: "markdown-viewditor",
    handDrawnSeed: 42,
    themeVariables: {
      ...(resolution.palette === "app"
        ? appThemeVariables(
            resolution.dark,
            resolution.scheme ?? "quiet",
            resolution.lightProjection,
            resolution.seed,
          )
        : {}),
      fontSize: MERMAID_FONT_SIZE,
    },
    // C4's box palette lives in the diagram CONFIG (the fixed blue/gray
    // set upstream — scalars replace cleanly in Mermaid's merge, unlike the
    // journey arrays below), so the scheme feeds it there. App palette
    // only — stock themes keep Mermaid's own C4 colors.
    ...(resolution.palette === "app"
      ? {
          c4: appC4Variables(
            resolution.dark,
            resolution.scheme ?? "quiet",
            resolution.lightProjection,
            resolution.seed,
          ),
        }
      : {}),
    // (Journey's `journey.actorColours`/`sectionFills` config arrays are
    // deliberately NOT set: Mermaid's config merge appends arrays instead
    // of replacing them, so the defaults would keep painting index 0..n —
    // journey's bars follow the theme through the `actorN`/`fillTypeN`
    // themeVariables instead, and the default-array attributes they
    // override are listed in the palette integration test.)
    // App-side CSS for paint themeVariables cannot reach (theme.ts's
    // appThemeCss) plus the dark-only legibility repairs.
    themeCSS:
      (resolution.palette === "app"
        ? appThemeCss(
            resolution.dark,
            resolution.scheme ?? "quiet",
            resolution.lightProjection,
            resolution.seed,
          )
        : "") +
      (resolution.dark
        ? // Sankey's gradient links are drawn with `mix-blend-mode: multiply`
          // at 0.5 opacity: on white that keeps them bright, on a dark
          // background multiply crushes them into the "large dark fields"
          // look. The renderer sets the blend inline, so `!important`.
          " .links .link { mix-blend-mode: normal !important; }"
        : ""),
    gantt: { useWidth: renderWidth },
  };
  await mod.default.initialize(config);
  initialized = true;
  lastInitKey = key;
}

/**
 * Mermaid's C4 renderer hard-codes `#444444` for relationship lines and
 * label text (presentation attributes — themeVariables cannot reach it)
 * while the arrowhead inherits the theme's `textColor`: in dark themes the
 * gray edge/label is barely visible against the background while its head
 * is near-white. Remap the hard-coded paint to the theme's text ink (the
 * head's own color) so edges match their arrowheads. Scoped to C4
 * diagrams — elsewhere `#444444` may be legitimate content.
 */
export function repairC4HardcodedPaint(svg: string, ink: string): string {
  return svg.replace(/(fill|stroke)="#444444"/gi, `$1="${ink}"`);
}

/**
 * Mermaid's timeline hard-codes `stroke="black"` and `#666` strokes/fills
 * for its axes, dotted lines and event text — invisible on dark
 * backgrounds (the "axis and dotted lines nearly black" report). Dark
 * themes remap them to the theme ink; light themes keep black (the
 * intended look there).
 */
export function repairTimelineHardcodedPaint(svg: string, ink: string): string {
  return svg
    .replace(/stroke="black"/gi, `stroke="${ink}"`)
    .replace(/(fill|stroke)="#666"/gi, `$1="${ink}"`);
}

/**
 * d3-scale-chromatic's `schemeTableau10` — the palette Mermaid's sankey
 * renderer hard-codes for node fills and link gradient stops when the
 * diagram source sets no per-node colors (`themeVariables` cannot reach it:
 * sankey is the one family whose palette lives in the renderer). Whatever
 * theme is selected, sankey came out in these ten colors.
 *
 * `remapSankeyPalette` swaps them, in scheme order, for the app's
 * categorical palette — the same colors pie slices and mindmap boxes show —
 * so sankey follows the theme like every other family. Scoped to `app`
 * renders ({@link MermaidThemeResolution.category}): a stock Mermaid theme
 * keeps its upstream look, and user-specified sankey node colors (any value
 * outside this scheme) are never touched.
 */
const SANKEY_D3_PALETTE = [
  "#4e79a7",
  "#f28e2c",
  "#e15759",
  "#76b7b2",
  "#59a14f",
  "#edc948",
  "#b07aa1",
  "#ff9da7",
  "#9c755f",
  "#bab0ab",
];

export function remapSankeyPalette(
  svg: string,
  palette: readonly string[],
): string {
  if (palette.length === 0) return svg;
  let out = svg;
  for (const [index, d3Color] of SANKEY_D3_PALETTE.entries()) {
    out = out.replace(
      new RegExp(d3Color, "gi"),
      palette[index % palette.length],
    );
  }
  return out;
}

/**
 * The categorical palette a render's category-dependent paint (sankey) maps
 * to: the theme-derived wheel, the neutral fixed palette, or nothing
 * (stock themes stay stock) — see {@link MermaidThemeResolution.category}.
 * A universal fixed diagram theme passes its own seed so sankey follows the
 * pinned look like every other family.
 */
function categoryPaletteFor(
  resolution: MermaidThemeResolution,
): readonly string[] | null {
  if (resolution.category === "stock") return null;
  return resolution.category === "fixed"
    ? FALLBACK_CATEGORY
    : schemePalette(
        resolution.dark,
        resolution.scheme ?? "quiet",
        resolution.lightProjection,
        resolution.seed,
      );
}

/**
 * Cache-key field on the markdown-it env holding the app theme snapshot for
 * the current render. Taken once in {@link preRenderMermaidBlocks} and shared
 * by the pre-render pass and the fence renderer, so their cache keys can
 * never disagree. Without it, a theme change mid-render made the fence
 * lookup miss (every diagram became a "Mermaid rendering failed" block) or
 * hit a stale theme's cache (diagrams kept the old colors).
 */
const THEME_SNAPSHOT_ENV_KEY = "mermaidAppTheme";

/**
 * Env key for the render's heavy-work reporter (`RenderOptions.
 * onHeavyRenderWork` in markdown-render.ts): the pre-render pass calls it
 * with the number of diagrams it is about to (re)render, so the viewer can
 * raise its "Rendering…" overlay for the heavy cases (theme/directive
 * changes) even on typing renders.
 */
const HEAVY_RENDER_WORK_ENV_KEY = "onHeavyRenderWork";

export function themeSnapshotFromEnv(
  env: Record<string, unknown> | undefined,
): AppThemeInfo | undefined {
  return env?.[THEME_SNAPSHOT_ENV_KEY] as AppThemeInfo | undefined;
}

/**
 * The engine-proof post-processing chain every cached SVG goes through. The
 * order is a contract (.agents/guides/math-mermaid.md "Mermaid Label Math Paint" / "Mermaid Edge
 * Stroke Width"):
 *
 *   1. `normalizeSvgTextOffsets` — em-based dy/dx label offsets drift under
 *      WebKit page zoom (text-offsets.ts).
 *   2. `clampNegativeStrokeWidths` — Mermaid's edge-depth ramp goes negative
 *      and vanishes on older WebKit (svg-css.ts).
 *   3. `pinLabelInkFloor` — labels paint in the DIAGRAM's ink; custom-theme
 *      rules targeting `p`/`code`/… inside labels must not repaint them
 *      (label-paint.ts).
 *   4. `pinLabelMathPaint` — label-math glyph paths are pinned to
 *      currentColor paint; Mermaid's theme CSS fills them black
 *      (label-paint.ts).
 *   5. The label pass, last and only after the paint pin — it bakes whatever
 *      paint is in effect into its output. The viewer rasterizes label math
 *      to `<img>` (math-labels.ts: WebKit paints KaTeX's positioned boxes
 *      inside `<foreignObject>` at untransformed coordinates, so live
 *      formulas hang off their labels' top-left corner there). Export
 *      converts labels to SVG text (fo-labels.ts), which must see live
 *      KaTeX to capture it — so it deliberately skips the rasterization.
 */
async function postProcessSvg(
  svg: string,
  labelPass: "rasterize" | "convert",
  repairs: {
    c4?: boolean;
    darkTimeline?: boolean;
    /** Sankey's renderer-hard-coded palette → the categorical palette. */
    categoryPalette?: readonly string[] | null;
  } = {},
): Promise<string> {
  // Hard-coded diagram paint precedes everything else so the label
  // passes see the theme ink (see repairC4HardcodedPaint /
  // repairTimelineHardcodedPaint) and the categorical colors.
  const ink = themeTextColorFromSvg(svg) ?? EXPORT_LABEL_INK;
  let source = repairs.c4 ? repairC4HardcodedPaint(svg, ink) : svg;
  if (repairs.darkTimeline) {
    source = repairTimelineHardcodedPaint(source, ink);
  }
  if (repairs.categoryPalette) {
    source = remapSankeyPalette(source, repairs.categoryPalette);
  }
  // The label-ink floor first: labels paint in the DIAGRAM's ink (custom
  // theme rules targeting p/code/… inside labels must not repaint them —
  // the Fall/forest quirk), and KaTeX glyph paths resolve currentColor
  // against it in the next pass.
  source = pinLabelInkFloor(source, ink);
  const engineProofed = pinLabelMathPaint(
    clampNegativeStrokeWidths(normalizeSvgTextOffsets(source)),
  );
  if (labelPass === "rasterize")
    return rasterizeMermaidLabelMath(engineProofed);
  // Pin the capture host's ink to the diagram theme's text colour. Label
  // math is baked to bitmaps whose ink would otherwise be the app theme's
  // viewer colour — a light gray from a dark theme, washed out inside the
  // light-themed export (see .agents/guides/math-mermaid.md, "Mermaid
  // Label Math Ink"). (The retired print variant kept the viewer ink;
  // every remaining convert caller wants the theme ink.)
  return convertForeignObjectLabels(engineProofed, {
    labelColor: themeTextColorFromSvg(engineProofed) ?? EXPORT_LABEL_INK,
  });
}

/**
 * The diagram theme's text ink: the `fill` of the root rule Mermaid emits
 * in its generated stylesheet (`#id { font-family:…; font-size:…; fill:… }`,
 * where `id` is the SVG root's id). That value is the theme's `textColor` —
 * what every plain `<text>` label in the diagram paints with — so using it
 * for captured label math keeps formulas on ink-parity with their exported
 * surroundings. `null` when the stylesheet or root rule is not shaped as
 * expected (callers fall back to {@link EXPORT_LABEL_INK}).
 */
export function themeTextColorFromSvg(svg: string): string | null {
  const rootId = /<svg\b[^>]*\bid="([^"]*)"/i.exec(svg)?.[1];
  const css = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(svg)?.[1];
  if (!rootId || !css) return null;
  for (const chunk of css.match(/[^{}]+\{[^{}]*\}/g) ?? []) {
    const brace = chunk.indexOf("{");
    if (chunk.slice(0, brace).trim() !== `#${rootId}`) continue;
    const fill = /\bfill\s*:\s*([^;}]+)/i.exec(chunk.slice(brace))?.[1]?.trim();
    if (fill) return fill;
  }
  return null;
}

/**
 * Render one diagram and produce its cached form: the zoom-normalized
 * Mermaid render followed by the post-processing chain ({@link postProcessSvg}).
 *
 * `ensureLoaded`/`ensureInitialized` are deliberately NOT part of this: the
 * pre-render pass loads and initializes inside its guarded region (a failure
 * poisons the pass through its error block) while export/print do both
 * outside (a failure propagates to the caller uncached and is retried on the
 * next call).
 */
async function renderDiagramSvg(
  mod: MermaidModule,
  cfg: {
    content: string;
    renderId: string;
    labelPass: "rasterize" | "convert";
    /** Dark (theme-aware) render: dark-paint repairs apply. */
    darkTheme?: boolean;
    /** Categorical palette for sankey's renderer palette (null = stock). */
    categoryPalette?: readonly string[] | null;
  },
): Promise<string> {
  await awaitLabelFonts(cfg.content);
  // Zoom-normalized measurement: on older WebKit, foreignObject label
  // rects are scaled by the page zoom and Mermaid bakes them into the
  // geometry (see fo-measure.ts).
  const { svg } = await withZoomNormalizedLabelMeasurement(
    () => mod.default.render(cfg.renderId, cfg.content),
    currentZoom(),
  );
  const isC4 = /^\s*C4(Context|Container|Component|Dynamic|Deployment)\b/m.test(
    cfg.content,
  );
  const isTimeline = /^\s*timeline\b/m.test(cfg.content);
  const isSankey = /^\s*sankey\b/m.test(cfg.content);
  return postProcessSvg(svg, cfg.labelPass, {
    c4: isC4,
    darkTimeline: isTimeline && cfg.darkTheme === true,
    // Scoped to sankey diagrams — elsewhere a Tableau hex may be
    // legitimate user content.
    categoryPalette: isSankey ? (cfg.categoryPalette ?? null) : null,
  });
}

export function preRenderMermaidBlocks(
  tokens: readonly MermaidFenceToken[],
  env: Record<string, unknown>,
  schema: FenceOptionSchema,
): Promise<void> {
  const appTheme = getAppTheme();
  env[THEME_SNAPSHOT_ENV_KEY] = appTheme;
  const queuedPass = preRenderQueue.then(() =>
    preRenderMermaidBlocksPass(tokens, env, schema, appTheme),
  );
  preRenderQueue = queuedPass.catch(() => undefined);
  return queuedPass;
}

async function preRenderMermaidBlocksPass(
  tokens: readonly MermaidFenceToken[],
  env: Record<string, unknown>,
  schema: FenceOptionSchema,
  appTheme: AppThemeInfo,
): Promise<void> {
  const mermaidTokens = tokens.filter(isMermaidFence);
  if (mermaidTokens.length === 0) return;

  // First pass: which diagrams actually miss the cache? The heavy-work
  // report goes out BEFORE the renders so the viewer can raise its busy
  // overlay above them (a theme/directive change misses every diagram at
  // once — the expensive case the overlay exists for).
  const pending: Array<{
    key: string;
    diagramContent: string;
    resolution: MermaidThemeResolution;
    renderWidth: number;
  }> = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const token = tokens[idx];
    if (!isMermaidFence(token)) continue;

    const diagramContent = token.content ?? "";
    // Resolve host options here so pre-rendering observes the same positional
    // directive and fence state as the synchronous fence renderer. The
    // resolved theme (theme.ts — from the `theme` option and any native
    // config.theme pin) and the render width derived from the options
    // participate in the raw SVG cache key (the width only for container-sized
    // diagrams, which are laid out for exactly that width); alignment does not.
    const options = resolveFenceOptions(token, env, idx, schema);
    const renderWidth = diagramRenderWidth(options);
    const resolution = resolveMermaidTheme({
      themeOption: options.theme,
      content: diagramContent,
      appTheme,
      variant: "viewer",
    });
    const key = cacheKey(diagramContent, resolution.key, renderWidth);
    if (!svgCache.has(key)) {
      pending.push({ key, diagramContent, resolution, renderWidth });
    }
  }
  if (pending.length > 0) {
    const report = env[HEAVY_RENDER_WORK_ENV_KEY] as
      ((count: number) => void) | undefined;
    report?.(pending.length);
  }

  let mod: MermaidModule | null = null;
  let loadFailed = false;

  // Render strictly one diagram after another. (A concurrent worker pool was
  // measured at ~0 wall-clock gain — `mermaid.render` is synchronous CPU on
  // the one JS thread, so JS-level concurrency has no async gaps to overlap.)
  for (const { key, diagramContent, resolution, renderWidth } of pending) {
    if (loadFailed) {
      svgCache.set(key, ERROR);
      continue;
    }

    const renderId = `mmd-${nextRenderId++}`;
    try {
      if (!mod) mod = await ensureLoaded();
      // Init inside the guarded region on purpose: a failed initialize lands
      // in the error block below (export/print initialize outside it — see
      // renderMermaidSvgForVariant).
      await ensureInitialized(mod, resolution, "viewer", renderWidth);
      svgCache.set(
        key,
        await renderDiagramSvg(mod, {
          content: diagramContent,
          renderId,
          labelPass: "rasterize",
          darkTheme: resolution.dark,
          categoryPalette: categoryPaletteFor(resolution),
        }),
      );
    } catch (err) {
      // Scope cleanup to this render's temp nodes (mirrored as
      // div#d<renderId> / iframe#i<renderId>): precise, and never sweeps
      // containers that did not belong to the failed render.
      removeMermaidTempElements(renderId);
      if (!mod) {
        loadFailed = true;
        console.error("[mermaid] Load error:", err);
      } else {
        console.error("[mermaid] Render error:", err);
      }
      svgCache.set(key, ERROR);
    }
  }
}

/**
 * Remove Mermaid's temporary render containers. Mermaid mirrors the render
 * id (`mmd-5`) as `div#dmmd-5` / `iframe#immd-5`. Pass a render id to clean
 * up after a single failed render — only that render's containers are
 * touched. Without an id, sweep everything left behind (used by the
 * export/print paths).
 */
function removeMermaidTempElements(renderId?: string): void {
  if (typeof document === "undefined") return;
  if (renderId !== undefined) {
    if (typeof document.getElementById !== "function") return;
    document.getElementById(`d${renderId}`)?.remove();
    document.getElementById(`i${renderId}`)?.remove();
    return;
  }
  if (typeof document.querySelectorAll !== "function") return;
  document
    .querySelectorAll('body > div[id^="dmmd-"], body > iframe[id^="immd-"]')
    .forEach((node) => node.remove());
}

export function renderMermaid(
  content: string,
  options: Record<string, unknown>,
  appTheme?: AppThemeInfo,
): string {
  // The same resolution as the pre-render pass (theme.ts): the `theme`
  // fence/directive option plus any native config.theme pin in `content`,
  // over the pass's app-theme snapshot. The two must agree on the cache key
  // or the fence lookup degrades to an error block.
  const resolution = resolveMermaidTheme({
    themeOption: options.theme,
    content,
    appTheme: appTheme ?? getAppTheme(),
    variant: "viewer",
  });
  const key = cacheKey(content, resolution.key, diagramRenderWidth(options));
  const cached = svgCache.get(key);
  // Tag the wrapper with a stable id — the SVG id namespace below.
  const wrapperId = nextWrapperId++;
  const attributes = wrapperAttributes(options);

  if (cached === ERROR || cached === undefined) {
    const escaped = escapeHtml(content);
    return `<div class="mermaid-block mermaid-error-block"${attributes}><pre class="mermaid-error">${escaped}</pre><p class="mermaid-error-msg">Mermaid rendering failed</p></div>`;
  }

  const fitToWidth = options.fitToWidth !== false;
  const svg = fitToWidth ? cached : normalizeSvgForNaturalSize(cached);
  const namespacedSvg = namespaceSvgIds(svg, `mmd-svg-${wrapperId}`);
  const body = fitToWidth
    ? namespacedSvg
    : `<div class="mermaid-scroll-content">${namespacedSvg}</div>`;

  return `<div class="mermaid-block"${attributes}>${body}</div>`;
}

export function clearMermaidCache(): void {
  svgCache.clear();
  initialized = false;
  lastInitKey = "";
  nextRenderId = 0;
  nextWrapperId = 0;
}

/**
 * Render a Mermaid diagram to a standalone SVG for export pipelines (ODT).
 *
 * Uses an export-specific Mermaid config so the SVG survives consumers
 * that are not a live HTML document (LibreOffice svgio, usvg/resvg, and
 * `Image`-based SVG rasterization):
 *   - `htmlLabels: true` plus `convertForeignObjectLabels` — labels are
 *     rendered with the viewer's HTML label layout (the reference the user
 *     sees on screen) and then rewritten into `<text>/<tspan>` measured
 *     from that layout. Mermaid's own `htmlLabels: false` text dialect is
 *     deliberately NOT used: it misplaces node labels (see fo-labels.ts).
 *   - concrete `fontFamily` — `font-family: inherit` has no parent in a
 *     standalone SVG and is dropped or mis-resolved.
 *   - `materializeSvgFonts` then copies the font stack onto every
 *     `<text>/<tspan>` as a presentation attribute, which LibreOffice
 *     honors more reliably than Mermaid's class/descendant CSS.
 *   - `materializeSvgPaint` flattens Mermaid's `<style>` paint (fills,
 *     strokes, fonts) into presentation attributes and drops the
 *     `<style>` block: LibreOffice's svgio does not support CSS
 *     combinators (tdf#129356) and would otherwise paint every shape
 *     with the SVG defaults (`fill: black`, `stroke: none`) — black node
 *     boxes, missing edge lines, black fill wedges on curved edges.
 *
 * Theme resolution honors the `options.documentThemes` flag (the ODT/DOCX
 * "keep the document's diagram themes" dialog option, default on): stock
 * pins render as pinned in every state, while the app-derived schemes
 * export either as the document resolves them — the theme's LIGHT FORM
 * (lightProjection: the theme's accent family on a fixed light page, so a
 * dark theme prints as its light form and never washed-out on white) — or,
 * the option off, in Mermaid's light "default" theme for a fully neutral
 * artifact. Captured label math
 * follows that theme too: its bitmaps are inked with the theme's text
 * colour, not the app viewer's (see `postProcessSvg` /
 * .agents/guides/math-mermaid.md, "Mermaid Label Math Ink"). The raw SVG
 * (with labels
 * already converted) is cached under an export-variant key so it is never
 * mixed up with the viewer's foreignObject output. IDs are namespaced per
 * call so several diagrams can coexist in one exported document, and the
 * SVG is normalized to explicit width/height so dimension sniffing never
 * sees percentage sizes.
 *
 * `options` are the diagram's resolved host options (`maxWidth`,
 * `fitToWidth`); the diagram is laid out for the width the viewer displays
 * it at ({@link diagramRenderWidth}) so exports match the screen — this is
 * what keeps gantt charts from being rebuilt at the window width.
 *
 * @throws If Mermaid fails to load or render the source.
 */
export async function renderMermaidSvgForExport(
  content: string,
  options: Record<string, unknown> = {},
): Promise<string> {
  return renderMermaidSvgForVariant(content, options, {
    // The real app theme: its accent hue is the export's color family
    // (lightProjection — theme.ts) and its identity keys the render cache.
    appTheme: getAppTheme(),
    variant: "export",
    renderIdPrefix: "mmd-export-",
    namespacePrefix: "mmd-exp-",
    materializeFonts: true,
    materializePaint: true,
  });
}

/**
 * Render a Mermaid diagram for the typeset PDF export (plan §5.5).
 *
 * Same pipeline as {@link renderMermaidSvgForExport} — label conversion
 * via `convertForeignObjectLabels` (the *only* label pass; it must see
 * live KaTeX and captures it into `<image>` itself), then
 * `materializeSvgPaint`/`materializeSvgFonts`, per-call id namespacing,
 * explicit width/height — but **theme-aware** like the print variant
 * (`getAppTheme()`): dark themes get dark diagrams on the dark page fill
 * instead of the neutral light export look. Label math ink follows the
 * diagram theme (`labelInk: "theme"`). Consumers with partial CSS support
 * (usvg/resvg — the Typst SVG renderer) get fully materialized paint and
 * fonts.
 */
export async function renderMermaidSvgForTypst(
  content: string,
  options: Record<string, unknown> = {},
): Promise<string> {
  return renderMermaidSvgForVariant(content, options, {
    appTheme: getAppTheme(),
    variant: "typst",
    renderIdPrefix: "mmd-typst-",
    namespacePrefix: "mmd-typst-",
    materializeFonts: true,
    materializePaint: true,
    bakeTextStyles: true,
  });
}

/**
 * The shared pipeline behind {@link renderMermaidSvgForExport} and
 * {@link renderMermaidSvgForPrint}: cache-fill for one diagram plus the
 * per-call tail (paint flattening for export, id namespacing, explicit
 * width/height, and for export the concrete font stack). The two families
 * differ only in config family / theme (see {@link ensureInitialized}),
 * the render-id and id-namespace prefixes, and whether fonts and paint are
 * materialized.
 *
 * The raw SVG (labels already converted) is cached under the variant's key
 * so it is never mixed up with the viewer's foreignObject output. A cached
 * ERROR is retried — each caller has its own per-diagram fallback (ODT
 * exports the source code) — while a failed render sweeps the temp
 * containers, caches ERROR, and throws a normalized Error. Captured label
 * math bakes in the diagram theme's ink ({@link postProcessSvg}).
 *
 * Load and initialize deliberately run OUTSIDE the guarded region: a load or
 * init failure propagates to the caller uncached and is retried on the next
 * call. The viewer pass loads/initializes inside its guard instead (see
 * {@link preRenderMermaidBlocksPass}), so one load failure can poison the
 * whole pass without retrying.
 */
async function renderMermaidSvgForVariant(
  content: string,
  options: Record<string, unknown>,
  cfg: {
    /**
     * App theme for theme-aware variants (typst) and for the export
     * variant's light projection: the accent hue (the export's color
     * family) and the theme identity (the render cache key).
     */
    appTheme: AppThemeInfo;
    variant: "export" | "typst";
    /** Prefix of this render's Mermaid render id (`mmd-export-` / `mmd-print-`). */
    renderIdPrefix: string;
    /** Prefix of the per-call id namespace (`mmd-exp-` / `mmd-print-`). */
    namespacePrefix: string;
    /** Export only: copy the concrete font stack onto the text shapes. */
    materializeFonts: boolean;
    /**
     * Export only: flatten the `<style>` CSS into presentation attributes
     * (`materializeSvgPaint`) so consumers with partial CSS support
     * (LibreOffice svgio, usvg/resvg) still paint the diagram correctly.
     */
    materializePaint: boolean;
    /**
     * Export only: bake the browser-resolved text styles (font sizes and
     * generic-family resolution — see svg-fonts.ts) into the text elements
     * before paint materialization. The typeset PDF sets this.
     */
    bakeTextStyles?: boolean;
  },
): Promise<string> {
  const renderWidth = diagramRenderWidth(options);
  // Same resolution as the viewer paths (theme.ts) — stock themes and native
  // pins render unmodified here too; the schemes follow the app theme
  // (typeset) or the export pipeline's "keep the document's themes" option
  // (`options.documentThemes` — the ODT/DOCX dialog checkbox, default on:
  // the scheme look from the fixed light skin; off: Mermaid's light
  // `default` for every diagram).
  const resolution = resolveMermaidTheme({
    themeOption: options.theme,
    content,
    appTheme: cfg.appTheme,
    variant: cfg.variant,
    documentThemes: options.documentThemes !== false,
  });
  const key = cacheKey(content, resolution.key, renderWidth, cfg.variant);
  let raw = svgCache.get(key);
  if (raw === ERROR) raw = undefined;

  if (!raw) {
    const mod = await ensureLoaded();
    await ensureInitialized(mod, resolution, cfg.variant, renderWidth);
    try {
      raw = await renderDiagramSvg(mod, {
        content,
        renderId: `${cfg.renderIdPrefix}${nextRenderId++}`,
        labelPass: "convert",
        darkTheme: resolution.dark,
        categoryPalette: categoryPaletteFor(resolution),
      });
      svgCache.set(key, raw);
    } catch (err) {
      removeMermaidTempElements();
      svgCache.set(key, ERROR);
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  // Font baking must see the un-flattened `<style>` (its class rules are
  // the cascade browsers render); everything after is attribute-only.
  const baked = cfg.bakeTextStyles ? bakeSvgTextStyles(raw) : raw;

  // Paint flattening (export only) must see the un-namespaced ids the
  // `<style>` selectors reference; the `url(#…)` values it writes are
  // rewritten by the namespacing pass like any other attribute.
  const painted = cfg.materializePaint ? materializeSvgPaint(baked) : baked;
  const svg = normalizeSvgForNaturalSize(
    namespaceSvgIds(painted, `${cfg.namespacePrefix}${nextWrapperId++}`),
  );
  return cfg.materializeFonts ? materializeSvgFonts(svg) : svg;
}

/**
 * Make text survive standalone SVG consumers. Mermaid emits `font-family`
 * only in CSS class/descendant rules (and used `inherit` for the viewer);
 * LibreOffice's svgio and usvg don't reliably apply those to `<text>`.
 * This pass (1) replaces the CSS-wide keyword `inherit` with the concrete
 * export stack and (2) copies that stack onto every `<text>`/`<tspan>` as
 * a presentation attribute, which all three consumers honor.
 */
function materializeSvgFonts(svg: string): string {
  let out = svg.replace(
    /font-family\s*:\s*inherit\b/gi,
    `font-family: ${EXPORT_FONT_FAMILY}`,
  );
  // Presentation attribute on the text shapes themselves. Skip tags that
  // already carry one so we never override a more specific Mermaid style.
  out = out.replace(
    /<(text|tspan)\b([^>]*?)(\/?)>/gi,
    (_tag, name: string, attrs: string, slash: string) => {
      if (/\sfont-family\s*=/i.test(attrs)) return _tag;
      return `<${name}${attrs} font-family="${EXPORT_FONT_FAMILY}"${slash}>`;
    },
  );
  return out;
}

interface MermaidFenceToken {
  type?: string;
  info?: string;
  content?: string;
}

function isMermaidFence(token: MermaidFenceToken): boolean {
  if (token.type !== "fence") return false;
  const language = (token.info ?? "").trim().split(/\s+/)[0]?.toLowerCase();
  return language === "mermaid";
}

function resolveFenceOptions(
  token: MermaidFenceToken,
  env: Record<string, unknown>,
  idx: number,
  schema: FenceOptionSchema,
): Record<string, unknown> {
  const rawAttrs = extractBraceAttrs((token.info ?? "").trim());
  const parsed = rawAttrs ? parseAttrString(rawAttrs) : {};
  const fenceOptions = validateExplicitFenceOptions(parsed, schema);
  const directiveOptions = getDirectiveState(env, "mermaid", idx);
  return mergeOptions(schema, directiveOptions, fenceOptions);
}

function wrapperAttributes(options: Record<string, unknown>): string {
  const align =
    options.align === "left" ||
    options.align === "right" ||
    options.align === "center"
      ? options.align
      : "center";
  const maxWidthValue = Number(options.maxWidth);
  const maxWidth = Number.isFinite(maxWidthValue)
    ? maxWidthValue
    : DEFAULT_MAX_WIDTH_PX;
  const fitToWidth = options.fitToWidth !== false;
  const fitAttribute = fitToWidth ? "" : ' data-fit-to-width="false"';
  return ` data-align="${align}"${fitAttribute} style="--mermaid-max-width: ${maxWidth}px"`;
}

function namespaceSvgIds(svg: string, namespace: string): string {
  const idMap = new Map<string, string>();
  const idAttributePattern =
    /(\s)id(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  const withNamespacedIds = svg.replace(/<[^>]+>/g, (tag) =>
    tag.replace(
      idAttributePattern,
      (
        _match,
        leading: string,
        equals: string,
        doubleQuoted: string | undefined,
        singleQuoted: string | undefined,
        bare: string | undefined,
      ) => {
        const id = doubleQuoted ?? singleQuoted ?? bare ?? "";
        const namespaced = `${namespace}-${id}`;
        idMap.set(id, namespaced);
        const quote =
          doubleQuoted !== undefined
            ? '"'
            : singleQuoted !== undefined
              ? "'"
              : "";
        return `${leading}id${equals}${quote}${namespaced}${quote}`;
      },
    ),
  );

  if (idMap.size === 0) return svg;

  const reference = (id: string): string => idMap.get(id) ?? id;

  const ariaIdReferenceAttributes = new Set([
    "aria-activedescendant",
    "aria-controls",
    "aria-describedby",
    "aria-details",
    "aria-errormessage",
    "aria-flowto",
    "aria-labelledby",
    "aria-owns",
  ]);

  return withNamespacedIds.replace(
    /<style\b[^>]*>[\s\S]*?<\/style>|<[^>]+>/gi,
    (fragment) => {
      let result = fragment.replace(
        /url\((\s*)#([^)]*?)(\s*)\)/gi,
        (_match, leading: string, id: string, trailing: string) =>
          `url(${leading}#${reference(id)}${trailing})`,
      );

      if (/^<style\b/i.test(fragment)) {
        // Shared contract: must also match ids sitting directly against a
        // declaration block (Mermaid's compact `#mmd-0{font-size:16px;…}` root
        // rule). See $lib/utils/css-id-rewrite.
        return rewriteIdSelectors(result, idMap);
      }

      result = result.replace(
        /(\s)((?:xlink:)?href)(\s*=\s*)(["'])#([^"']+)\4/gi,
        (
          _match,
          leading: string,
          attribute: string,
          equals: string,
          quote: string,
          id: string,
        ) => `${leading}${attribute}${equals}${quote}#${reference(id)}${quote}`,
      );

      return result.replace(
        /(\s)(aria-[\w-]+)(\s*=\s*)(["'])([^"']*)\4/gi,
        (
          _match,
          leading: string,
          attribute: string,
          equals: string,
          quote: string,
          value: string,
        ) => {
          if (!ariaIdReferenceAttributes.has(attribute.toLowerCase())) {
            return _match;
          }
          const namespacedValue = value.replace(/\S+/g, (id) => reference(id));
          return `${leading}${attribute}${equals}${quote}${namespacedValue}${quote}`;
        },
      );
    },
  );
}

function normalizeSvgForNaturalSize(svg: string): string {
  const openingTag = svg.match(/<svg\b[^>]*>/i);
  if (!openingTag || openingTag.index === undefined) return svg;

  const viewBox = openingTag[0].match(/\bviewBox\s*=\s*(["'])([^"']+)\1/i);
  if (!viewBox) return svg;

  const dimensions = viewBox[2]
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    dimensions.length !== 4 ||
    !Number.isFinite(dimensions[2]) ||
    !Number.isFinite(dimensions[3]) ||
    dimensions[2] <= 0 ||
    dimensions[3] <= 0
  ) {
    return svg;
  }

  let attributes = openingTag[0].slice(4, -1);
  const width = String(dimensions[2]);
  const height = String(dimensions[3]);
  attributes = replaceSvgAttribute(attributes, "width", width);
  attributes = replaceSvgAttribute(attributes, "height", height);

  const styleMatch = attributes.match(/\sstyle\s*=\s*(["'])(.*?)\1/i);
  if (styleMatch && /(?:^|;)\s*max-width\s*:/i.test(styleMatch[2])) {
    const style = styleMatch[2]
      .split(";")
      .map((declaration) => declaration.trim())
      .filter(
        (declaration) => declaration && !/^max-width\s*:/i.test(declaration),
      )
      .join("; ");
    attributes = style
      ? attributes.replace(styleMatch[0], ` style="${style}"`)
      : attributes.replace(styleMatch[0], "");
  }

  const normalizedOpeningTag = `<svg${attributes}>`;
  return (
    svg.slice(0, openingTag.index) +
    normalizedOpeningTag +
    svg.slice(openingTag.index + openingTag[0].length)
  );
}

function replaceSvgAttribute(
  attributes: string,
  name: "width" | "height",
  value: string,
): string {
  const pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`, "i");
  if (pattern.test(attributes)) {
    return attributes.replace(pattern, ` ${name}="${value}"`);
  }
  return `${attributes} ${name}="${value}"`;
}
