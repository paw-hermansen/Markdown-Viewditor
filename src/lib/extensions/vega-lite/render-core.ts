import type { VegaLiteRenderOptions } from "./schema";
import { createVegaLoader, INLINE_ONLY_DATA_MESSAGE } from "./loader";
import {
  buildVegaConfig,
  EXPORT_FONT_STACK,
  resolveThemeChoice,
} from "./theme-config";
import { rasterizeVegaLabelMath } from "./math-labels";
import { rewriteImageHrefs } from "./image-hrefs";

/**
 * The render core — the reuse seam for a future `vega-down` fence
 * (plan §2): an already-parsed Vega-Lite spec in, a post-processed SVG
 * string (plus non-fatal warnings) out. No fence, JSON, or wrapper
 * knowledge lives here.
 *
 * Rendering is CSP-safe end to end (plan §5, pinned by the
 * upgrade-contract test): `vega.parse(spec, undefined, { ast: true })` plus
 * the vega-interpreter as the View's `expr` evaluator — the default
 * `Function`-constructor path is never taken, so the Tauri CSP stays
 * `script-src 'self' 'unsafe-inline'` with no `unsafe-eval`.
 */
type VegaLiteModule = typeof import("vega-lite");
type VegaModule = typeof import("vega");
type VegaInterpreterModule = typeof import("vega-interpreter");

interface VegaModules {
  vl: VegaLiteModule;
  vega: VegaModule;
  expressionInterpreter: VegaInterpreterModule["expressionInterpreter"];
}

let modulesPromise: Promise<VegaModules> | null = null;

/**
 * Lazy-load the vega + vega-lite + vega-interpreter chunks (code-split by
 * Vite). Idempotent; a failed load is not cached so a later render can
 * retry (the SMILES convention).
 */
export function ensureVegaLoaded(): Promise<VegaModules> {
  if (!modulesPromise) {
    modulesPromise = Promise.all([
      import("vega-lite"),
      import("vega"),
      import("vega-interpreter"),
    ]).then(
      ([vl, vega, interpreter]): VegaModules => ({
        vl,
        vega,
        expressionInterpreter: interpreter.expressionInterpreter,
      }),
      (err) => {
        modulesPromise = null;
        throw err;
      },
    );
  }
  return modulesPromise;
}

/**
 * Reject any non-inline data source (plan §6): every `data` object with a
 * `url` key — top-level, in layers, facets, concats, repeats. Vega swallows
 * loader rejections (runAsync resolves with an empty dataset), so this walk
 * is the user-facing enforcement; the loader's rejecting `load` is the
 * backstop.
 */
export function validateSpecInlineOnly(spec: unknown): void {
  const seen = new Set<unknown>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    const obj = node as Record<string, unknown>;
    const data = obj.data;
    if (
      data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      typeof (data as Record<string, unknown>).url === "string"
    ) {
      throw new Error(INLINE_ONLY_DATA_MESSAGE);
    }
    for (const value of Object.values(obj)) walk(value);
  };
  walk(spec);
}

export interface VegaRenderContext {
  /** `export` renders the neutral-document look (light theme, concrete font);
   * `typst` keeps the viewer's theme (the typeset PDF is theme-capable) but
   * uses the same concrete export font. */
  variant?: "viewer" | "export" | "typst";
  /** Document file for local image-href resolution (may be null). */
  baseFile?: string | null;
}

export interface VegaSvgResult {
  svg: string;
  /** Non-fatal issues (e.g. an image file that could not be read). */
  warnings: string[];
}

function postProcessSvg(svg: string, baseFile: string | null): string {
  if (typeof DOMParser === "undefined") return svg;
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement as unknown as SVGSVGElement | null;
  if (!root || root.tagName.toLowerCase() !== "svg") return svg;
  pinSvgDimensions(root);
  rewriteImageHrefs(root, baseFile);
  return new XMLSerializer().serializeToString(root);
}

/**
 * Guarantee numeric `width`/`height` attributes on the root `<svg>` from the
 * viewBox when missing — `sniffSvgDimensions` (ODT/DOCX) depends on them.
 * Vega's `toSVG()` already emits them; this is the safety net, pinned by the
 * upgrade-contract test.
 */
export function pinSvgDimensions(root: SVGSVGElement): void {
  const parts = (root.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const pairs: Array<["width" | "height", number]> = [
    ["width", 2],
    ["height", 3],
  ];
  for (const [name, index] of pairs) {
    const current = parseFloat(root.getAttribute(name) ?? "");
    if (Number.isFinite(current) && current > 0) continue;
    const fromViewBox = parts[index];
    if (Number.isFinite(fromViewBox) && fromViewBox > 0) {
      root.setAttribute(name, String(Math.round(fromViewBox * 100) / 100));
    }
  }
}

function svgAttrNumber(tag: string, name: string): number | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(tag);
  if (!match) return null;
  const value = parseFloat(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function svgAttrRound(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/**
 * Multiply the root `<svg>` width/height attributes by `scale`, leaving the
 * viewBox untouched — a pure vector resize (the SMILES `applyScale`
 * precedent), so the chart scales without re-rendering. A missing
 * `viewBox` is filled from the *original* dimensions so content scales with
 * the viewport. The scale is applied at emit time (the render cache key
 * deliberately excludes display-size options — see renderer.ts).
 *
 * String-level on purpose: the fence renderer runs in DOM-less tests, and
 * only the root tag is touched (attributes are double-quoted — the
 * XMLSerializer contract).
 */
export function scaleSvgString(svg: string, scale: number): string {
  if (scale === 1) return svg;
  const match = /<svg\b[^>]*>/.exec(svg);
  if (!match || match.index === undefined) return svg;
  const tag = match[0];
  const width = svgAttrNumber(tag, "width");
  const height = svgAttrNumber(tag, "height");
  if (width === null && height === null) return svg;

  let next = tag;
  if (width !== null) {
    next = next.replace(
      /(\swidth\s*=\s*)"[^"]*"/,
      `$1"${svgAttrRound(width * scale)}"`,
    );
  }
  if (height !== null) {
    next = next.replace(
      /(\sheight\s*=\s*)"[^"]*"/,
      `$1"${svgAttrRound(height * scale)}"`,
    );
  }
  if (!/\sviewBox\s*=/.test(next) && width !== null && height !== null) {
    next = next.replace(
      /\/?>$/,
      (closing) =>
        ` viewBox="0 0 ${svgAttrRound(width)} ${svgAttrRound(height)}"${closing}`,
    );
  }
  return svg.slice(0, match.index) + next + svg.slice(match.index + tag.length);
}

/**
 * Render one parsed Vega-Lite spec to a standalone SVG string (explicit
 * root dimensions, attribute-painted, no `<style>` block — the export
 * contract, plan §10). Throws on invalid specs; callers wanting a graceful
 * HTML fallback go through `renderVegaLiteFence` in renderer.ts.
 *
 * Theme contract (the `testing/VegaLite-All.md` dark-export bug): only the
 * viewer's `auto` mode reads live DOM tokens. Exports resolve `auto` to the
 * fixed light look, and a pinned `theme=light|dark` is a self-contained
 * look everywhere — fixed palette plus its own painted background — so it
 * never changes with the app theme and stays legible on a white page.
 */
export async function renderVegaLiteSpec(
  spec: object,
  options: VegaLiteRenderOptions,
  context: VegaRenderContext = {},
): Promise<VegaSvgResult> {
  validateSpecInlineOnly(spec);
  const { vl, vega, expressionInterpreter } = await ensureVegaLoaded();
  const variant = context.variant ?? "viewer";
  const pinned = options.theme === "light" || options.theme === "dark";
  // Export family (export, typst) = concrete font stack; only the neutral
  // export forces the light look — `typst` stays theme-aware with the
  // viewer's theme resolution and DOM tokens (plan §5.5).
  const exportFamily = variant === "export" || variant === "typst";
  const theme =
    variant === "export"
      ? options.theme === "auto"
        ? "light"
        : options.theme
      : resolveThemeChoice(options.theme);
  const warnings: string[] = [];
  const config = buildVegaConfig(theme, {
    font: exportFamily ? EXPORT_FONT_STACK : undefined,
    useDomTokens: variant !== "export" && !pinned,
    paintBackground: pinned,
  });
  const compiled = vl.compile(spec as never, { config });
  const runtime = vega.parse(compiled.spec, undefined, { ast: true });
  const view = new vega.View(runtime, {
    expr: expressionInterpreter,
    renderer: "svg",
    loader: createVegaLoader({
      baseFile: context.baseFile ?? null,
      warnings,
    }),
  });
  try {
    await view.runAsync();
    const svg = await view.toSVG();
    const processed = postProcessSvg(svg, context.baseFile ?? null);
    // Label math rasterizes last in the post-process chain (plan §8): the
    // formula images are data: URIs and need no export-side handling. The
    // math glyphs are painted in the theme foreground like their labels.
    const mathColor = (config as { text?: { color?: string } }).text?.color;
    const withMath = await rasterizeVegaLabelMath(processed, {
      color: mathColor,
    });
    return { svg: withMath, warnings };
  } finally {
    view.finalize();
  }
}
