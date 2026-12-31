import type { MermaidConfig } from "mermaid";
import { resolveFenceTokenOptions } from "../fence-resolve";
import { isSourceOnlyFence } from "../fence-options";
import { getFenceDirectiveState } from "../directives";
import {
  createFenceRenderCache,
  snapshotAppTheme,
  appThemeSnapshotFromEnv,
  type FenceRenderTask,
} from "../fence-render-cache";
import { errorBlock } from "../fence-blocks";
import type { FenceOptionSchema, MarkdownRenderEnv } from "../types";
import { recordVisualHtml } from "$lib/utils/visual-source";
import { ensureConstructableStylesheet } from "./css-stylesheet-shim";
import { withZoomNormalizedLabelMeasurement } from "./fo-measure";
import { getAppTheme } from "$lib/utils/diagram-colors";
import { VIEWER_CONTENT_MAX_WIDTH_PX } from "$lib/constants/layout";
import { MERMAID_FONT_SIZE } from "./styles";
import {
  appC4Variables,
  appThemeCss,
  appThemeVariables,
  resolveMermaidTheme,
  type AppThemeInfo,
  type MermaidRenderVariant,
  type MermaidThemeResolution,
} from "./theme";
import {
  categoryPaletteFor,
  remapSankeyPalette,
  repairC4HardcodedPaint,
  repairTimelineHardcodedPaint,
} from "./repairs";
import { normalizeSvgTextOffsets } from "./text-offsets";
import { clampNegativeStrokeWidths } from "./svg-css";
import { pinLabelInkFloor, pinLabelMathPaint } from "./label-paint";
import { convertForeignObjectLabels } from "./fo-labels";
import { rasterizeMermaidLabelMath } from "./math-labels";
import { namespaceSvgIds, normalizeSvgForNaturalSize } from "./svg-utils";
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
// those and only those. The shared fence-render cache mechanics (serialized
// pre-render queue, env theme snapshot, load-failure poison, heavy-work
// hook) live in ../fence-render-cache.ts.
const svgCache = createFenceRenderCache<string, MermaidModule>({
  logLabel: "[mermaid]",
  loadFailureEntry: ERROR,
});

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
 * Cache-key field on the markdown-it env holding the app theme snapshot for
 * the current render. Taken once in {@link preRenderMermaidBlocks} and shared
 * by the pre-render pass and the fence renderer, so their cache keys can
 * never disagree. Without it, a theme change mid-render made the fence
 * lookup miss (every diagram became a "Mermaid rendering failed" block) or
 * hit a stale theme's cache (diagrams kept the old colors).
 */
const THEME_SNAPSHOT_ENV_KEY = "mermaidAppTheme";

export function themeSnapshotFromEnv(
  env: MarkdownRenderEnv | undefined,
): AppThemeInfo | undefined {
  return appThemeSnapshotFromEnv(env, THEME_SNAPSHOT_ENV_KEY);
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

/**
 * Async pre-render pass (called via the extension's `preRenderBlocks`):
 * snapshot the app theme into the env once (mid-render theme changes must
 * not scatter cache keys), then fill the cache fence by fence, strictly
 * sequentially. Failures land in the cache as error entries so renderFence
 * degrades per block. The heavy-work report goes out BEFORE the renders so
 * the viewer can raise its busy overlay above them (a theme/directive change
 * misses every diagram at once — the expensive case the overlay exists for).
 */
export function preRenderMermaidBlocks(
  tokens: readonly MermaidFenceToken[],
  env: MarkdownRenderEnv,
  schema: FenceOptionSchema,
): Promise<void> {
  const appTheme = snapshotAppTheme(env, THEME_SNAPSHOT_ENV_KEY);
  return svgCache.enqueue(() =>
    preRenderMermaidBlocksPass(tokens, env, schema, appTheme),
  );
}

async function preRenderMermaidBlocksPass(
  tokens: readonly MermaidFenceToken[],
  env: MarkdownRenderEnv,
  schema: FenceOptionSchema,
  appTheme: AppThemeInfo,
): Promise<void> {
  // First pass: which diagrams actually miss the cache?
  const pending: Array<FenceRenderTask<string, MermaidModule>> = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const token = tokens[idx];
    if (!isMermaidFence(token, env, idx)) continue;

    const diagramContent = token.content ?? "";
    // Resolve host options here so pre-rendering observes the same positional
    // directive, fence, and layout-cell state as the synchronous fence
    // renderer (the one shared resolution path, fence-resolve.ts). The
    // resolved theme (theme.ts — from the `theme` option and any native
    // config.theme pin) and the render width derived from the options
    // participate in the raw SVG cache key (the width only for container-sized
    // diagrams, which are laid out for exactly that width); alignment does not.
    const options = resolveFenceTokenOptions(
      token,
      env,
      idx,
      "mermaid",
      schema,
    );
    const renderWidth = diagramRenderWidth(options);
    const resolution = resolveMermaidTheme({
      themeOption: options.theme,
      content: diagramContent,
      appTheme,
      variant: "viewer",
    });
    const key = cacheKey(diagramContent, resolution.key, renderWidth);
    if (svgCache.has(key)) continue;

    // Render ids are allocated per attempted render (never for poisoned
    // fences) and shared with the failure cleanup below.
    let renderId: string | null = null;
    const nextRenderIdForTask = (): string =>
      (renderId ??= `mmd-${takeRenderId()}`);
    pending.push({
      key,
      render: async (mod) => {
        // Init inside the guarded region on purpose: a failed initialize lands
        // in the error block below (export/print initialize outside it — see
        // renderMermaidSvgForVariant in export-render.ts).
        await ensureInitialized(mod, resolution, "viewer", renderWidth);
        return renderDiagramSvg(mod, {
          content: diagramContent,
          renderId: nextRenderIdForTask(),
          labelPass: "rasterize",
          darkTheme: resolution.dark,
          categoryPalette: categoryPaletteFor(resolution),
        });
      },
      failedEntry: () => ERROR,
      // Scope cleanup to this render's temp nodes (mirrored as
      // div#d<renderId> / iframe#i<renderId>): precise, and never sweeps
      // containers that did not belong to the failed render.
      cleanupAfterFailure: () =>
        removeMermaidTempElements(nextRenderIdForTask()),
      logRenderFailure: (err) => console.error("[mermaid] Render error:", err),
    });
  }
  await svgCache.runPass({ env, tasks: pending, load: ensureLoaded });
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
  env?: MarkdownRenderEnv,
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
  const wrapperId = takeWrapperId();

  if (cached === ERROR || cached === undefined) {
    return errorBlock(
      "mermaid",
      content,
      wrapperAlign(options),
      "Mermaid rendering failed",
      wrapperExtras(options),
    );
  }

  const fitToWidth = options.fitToWidth !== false;
  const svg = fitToWidth ? cached : normalizeSvgForNaturalSize(cached);
  const namespacedSvg = namespaceSvgIds(svg, `mmd-svg-${wrapperId}`);
  const body = fitToWidth
    ? namespacedSvg
    : `<div class="mermaid-scroll-content">${namespacedSvg}</div>`;

  const html = `<div class="mermaid-block"${wrapperAttributes(options)}>${body}</div>`;
  return recordVisualHtml(
    html,
    {
      kind: "mermaid",
      source: content,
      options: { ...options },
      renderWidthPx: diagramRenderWidth(options),
    },
    env,
  );
}

export function clearMermaidCache(): void {
  svgCache.clear();
  initialized = false;
  lastInitKey = "";
  nextRenderId = 0;
  nextWrapperId = 0;
}

/** Next Mermaid render id number (shared by viewer and export renders). */
export function takeRenderId(): number {
  return nextRenderId++;
}

/** Next wrapper id number (the SVG id namespace per placed embed). */
export function takeWrapperId(): number {
  return nextWrapperId++;
}

interface MermaidFenceToken {
  type?: string;
  info?: string;
  content?: string;
  /** Layout-cell fallback metadata (see fence-resolve.ts). */
  meta?: unknown;
}

function isMermaidFence(
  token: MermaidFenceToken,
  env: Record<string, unknown>,
  idx: number,
): boolean {
  if (token.type !== "fence") return false;
  const info = token.info ?? "";
  if (isSourceOnlyFence(info, getFenceDirectiveState(env, info, idx)))
    return false;
  const language = info.trim().split(/\s+/)[0]?.toLowerCase();
  return language === "mermaid";
}

function wrapperAlign(options: Record<string, unknown>): string {
  return options.align === "left" ||
    options.align === "right" ||
    options.align === "center"
    ? options.align
    : "center";
}

function wrapperExtras(options: Record<string, unknown>): string {
  const maxWidthValue = Number(options.maxWidth);
  const maxWidth = Number.isFinite(maxWidthValue)
    ? maxWidthValue
    : DEFAULT_MAX_WIDTH_PX;
  const fitToWidth = options.fitToWidth !== false;
  const fitAttribute = fitToWidth ? "" : ' data-fit-to-width="false"';
  return `${fitAttribute} style="--mermaid-max-width: ${maxWidth}px"`;
}

function wrapperAttributes(options: Record<string, unknown>): string {
  return ` data-align="${wrapperAlign(options)}"${wrapperExtras(options)}`;
}

// Engine internals shared with the export variants (export-render.ts) and
// the repair/sizing seams above; import sites outside the mermaid folder
// keep using this module's public names.
export {
  cacheKey,
  ensureInitialized,
  ensureLoaded,
  EXPORT_FONT_FAMILY,
  ERROR,
  removeMermaidTempElements,
  renderDiagramSvg,
  svgCache,
};

// The names below keep their historical home (import sites unchanged).
export {
  repairC4HardcodedPaint,
  repairTimelineHardcodedPaint,
  remapSankeyPalette,
} from "./repairs";
export {
  renderMermaidSvgForExport,
  renderMermaidSvgForTypst,
} from "./export-render";
