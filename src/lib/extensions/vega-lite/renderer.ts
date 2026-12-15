import { escapeHtml } from "$lib/utils/escape";
import {
  extractBraceAttrs,
  parseAttrString,
  validateExplicitFenceOptions,
} from "../fence-options";
import { getDirectiveState } from "../directives";
import { mergeOptions } from "../directive-merge";
import type { FenceOptionSchema } from "../types";
import {
  narrowVegaLiteOptions,
  resolveVegaLiteOptions,
  VEGA_LITE_OPTIONS_SCHEMA,
  type VegaLiteRenderOptions,
} from "./schema";
import {
  ensureVegaLoaded,
  renderVegaLiteSpec,
  scaleSvgString,
  type VegaSvgResult,
} from "./render-core";
import { getVegaAppTheme, type VegaAppThemeInfo } from "./theme-config";

/**
 * Vega-Lite fence renderer: the mermaid pattern, not the SMILES one.
 * `renderFence` must return synchronously but vega rendering is async, so
 * `preRenderVegaLiteBlocks` renders every fence into {@link svgCache} first
 * and the fence renderer is a cache lookup. The cache key carries the
 * resolved theme inputs (type + id + `theme=` choice) and the spec text —
 * alignment and `fitToWidth` are wrapper CSS and deliberately outside the
 * key.
 *
 * SVGs are single-pipeline: viewer and export both flow through
 * `renderVegaLiteSpec` (`variant` switches the neutral-document theme and
 * font). There is no `<foreignObject>` dialect to fork like Mermaid's.
 */

const THEME_SNAPSHOT_ENV_KEY = "vegaLiteAppTheme";

interface VegaLiteFenceToken {
  type?: string;
  info?: string;
  content?: string;
}

/** Rendered svg + warnings, or an error entry for a fence that failed. */
type CacheEntry = { svg: string; warnings: string[] } | { error: string };

const svgCache = new Map<string, CacheEntry>();
let renderQueue: Promise<void> = Promise.resolve();

export function themeSnapshotFromEnv(
  env: Record<string, unknown> | undefined,
): VegaAppThemeInfo | undefined {
  return env?.[THEME_SNAPSHOT_ENV_KEY] as VegaAppThemeInfo | undefined;
}

function cacheKey(
  content: string,
  appTheme: VegaAppThemeInfo,
  options: VegaLiteRenderOptions,
): string {
  return JSON.stringify([
    appTheme.type,
    appTheme.themeId,
    options.theme,
    content,
  ]);
}

function isVegaLiteFence(token: VegaLiteFenceToken): boolean {
  if (token.type !== "fence") return false;
  const language = (token.info ?? "").trim().split(/\s+/)[0]?.toLowerCase();
  return language === "vega-lite" || language === "vegalite";
}

/**
 * Resolve a fence token's host options exactly like the synchronous fence
 * renderer does (brace attrs + positional directive state + schema merge),
 * so pre-rendering and renderFence agree on the cache key inputs.
 */
function resolveFenceOptions(
  token: VegaLiteFenceToken,
  env: Record<string, unknown>,
  idx: number,
  schema: FenceOptionSchema,
): Record<string, unknown> {
  const rawAttrs = extractBraceAttrs((token.info ?? "").trim());
  const parsed = rawAttrs ? parseAttrString(rawAttrs) : {};
  const fenceOptions = validateExplicitFenceOptions(parsed, schema);
  const directiveOptions = getDirectiveState(env, "vega-lite", idx);
  return mergeOptions(schema, directiveOptions, fenceOptions);
}

/** Parse fence JSON; map parse-error positions to content line/column. */
export function parseVegaLiteSpec(content: string): object {
  try {
    return JSON.parse(content) as object;
  } catch (err) {
    throw new Error(jsonErrorMessage(err, content));
  }
}

function jsonErrorMessage(err: unknown, content: string): string {
  const message = err instanceof Error ? err.message : String(err);
  const reason = message
    // WebKit names its parser ("JSON Parse error: …"); the "Invalid JSON:"
    // label below already says that.
    .replace(/^JSON Parse error:\s*/, "")
    .replace(/ in JSON at position.*$/, "")
    .replace(/ at position.*$/, "");
  // Some engines carry the error offset in the message (V8: "at position
  // N"); WebKit's message has none at all. Recover the offset by prefix
  // scan when the message does not.
  const match = /position (\d+)/.exec(message);
  const offset = match ? Number(match[1]) : findJsonErrorOffset(content);
  if (offset === null) return `Invalid JSON: ${reason}`;
  const before = content.slice(0, offset);
  const line = before.split("\n").length;
  const column = offset - before.lastIndexOf("\n");
  return `Invalid JSON: ${reason} (line ${line}, column ${column})`;
}

/**
 * First offset at which the JSON prefix is *syntactically* wrong (as
 * opposed to merely incomplete). Incomplete prefixes — truncated objects,
 * unterminated strings — are expected mid-scan and skipped. Returns null
 * when the content is only ever incomplete (e.g. an unclosed brace) or
 * when the content is too large to scan prefix-by-prefix.
 *
 * "Incomplete" is decided structurally ({@link isCompletableJsonPrefix}),
 * never from the engine's error wording: WebKit reports a truncated `{` as
 * "Expected '}'" — the very message it gives for a real missing comma — so
 * a wording match abandons the scan at offset 0 and pins every error to
 * line 1, column 1.
 */
function findJsonErrorOffset(content: string): number | null {
  const MAX_SCAN = 100_000;
  if (content.length > MAX_SCAN) return null;
  for (let end = 1; end <= content.length; end++) {
    const prefix = content.slice(0, end);
    try {
      JSON.parse(prefix);
      // A prefix parsed cleanly: the remaining error (if any) is trailing
      // garbage whose first character is at `end`.
      return end < content.length ? end : null;
    } catch {
      if (isCompletableJsonPrefix(prefix)) continue;
      return end - 1;
    }
  }
  return null;
}

/**
 * Is `prefix` merely truncated (still growable into valid JSON) or already
 * syntactically wrong? Structural and engine-independent: build the
 * completions a truncated-but-valid prefix could take — close an open
 * string, fill an expected key/value/literal tail, close open brackets —
 * and let `JSON.parse` judge each. The engine stays the syntax authority;
 * no engine error *wording* is trusted (see `findJsonErrorOffset`).
 */
export function isCompletableJsonPrefix(prefix: string): boolean {
  return jsonCompletionSuffixes(prefix).some((suffix) => {
    try {
      JSON.parse(prefix + suffix);
      return true;
    } catch {
      return false;
    }
  });
}

/** Candidate suffixes that could complete a truncated-but-valid prefix. */
function jsonCompletionSuffixes(prefix: string): string[] {
  let inString = false;
  let escaped = false;
  /** Remaining hex digits of an open `\uXXXX` escape inside a string. */
  let escapeDigits = 0;
  const stack: Array<"{" | "["> = [];
  let lastSig = "";
  for (const ch of prefix) {
    if (inString) {
      if (escapeDigits > 0) {
        if (/[0-9a-fA-F]/.test(ch)) escapeDigits--;
        else escapeDigits = 0;
        continue;
      }
      if (escaped) {
        escaped = false;
        if (ch === "u") escapeDigits = 4;
        continue;
      }
      if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
    if (!/\s/.test(ch)) lastSig = ch;
  }

  // Close the open string first: complete a partial `\uXXXX` escape, or
  // escape a dangling backslash, before the closing quote.
  const head = inString
    ? escapeDigits > 0
      ? "0".repeat(escapeDigits) + '"'
      : escaped
        ? '\\"'
        : '"'
    : "";
  const closers = stack
    .slice()
    .reverse()
    .map((frame) => (frame === "{" ? "}" : "]"))
    .join("");

  let tails: string[];
  if (lastSig === '"') {
    // A string token is either an object key awaiting `: value` or a
    // finished value.
    tails = [":null", ""];
  } else if (lastSig === ":") {
    tails = ["null"];
  } else if (lastSig === "," || lastSig === "{" || lastSig === "[") {
    // A key/value is expected: `"":null` in objects, `null` in arrays.
    tails = [stack[stack.length - 1] === "{" ? '"":null' : "null"];
  } else if (
    lastSig === "-" ||
    lastSig === "+" ||
    lastSig === "." ||
    lastSig === "e" ||
    lastSig === "E"
  ) {
    // A number is mid-token.
    tails = ["0"];
  } else {
    // A finished value — or a truncated `true`/`false`/`null`.
    tails = [""];
    const word = /[A-Za-z]+$/.exec(prefix)?.[0] ?? "";
    for (const literal of ["true", "false", "null"]) {
      if (word !== "" && literal.startsWith(word) && literal !== word) {
        tails.push(literal.slice(word.length));
      }
    }
  }
  return tails.map((tail) => head + tail + closers);
}

/**
 * Async pre-render pass (called via the extension's `preRenderBlocks`):
 * snapshot the app theme into the env once (mid-render theme changes must
 * not scatter cache keys — the mermaid THEME_SNAPSHOT contract), then fill
 * the cache fence by fence, strictly sequentially. Failures land in the
 * cache as error entries so renderFence degrades per block.
 */
export function preRenderVegaLiteBlocks(
  tokens: readonly VegaLiteFenceToken[],
  env: Record<string, unknown>,
  schema: FenceOptionSchema,
): Promise<void> {
  const appTheme = getVegaAppTheme();
  env[THEME_SNAPSHOT_ENV_KEY] = appTheme;
  const queuedPass = renderQueue.then(() =>
    preRenderPass(tokens, env, schema, appTheme),
  );
  renderQueue = queuedPass.catch(() => undefined);
  return queuedPass;
}

async function preRenderPass(
  tokens: readonly VegaLiteFenceToken[],
  env: Record<string, unknown>,
  schema: FenceOptionSchema,
  appTheme: VegaAppThemeInfo,
): Promise<void> {
  let loaded = false;
  let loadFailed = false;

  for (let idx = 0; idx < tokens.length; idx++) {
    const token = tokens[idx];
    if (!isVegaLiteFence(token)) continue;

    const content = token.content ?? "";
    const options = narrowVegaLiteOptions(
      resolveFenceOptions(token, env, idx, schema),
    );
    const key = cacheKey(content, appTheme, options);
    if (svgCache.has(key)) continue;

    if (loadFailed) {
      svgCache.set(key, { error: "vega-lite failed to load" });
      continue;
    }
    try {
      // Load inside the guarded region on purpose: a failed chunk load lands
      // in the error entry below and poisons the rest of the pass (mermaid's
      // loadFailed pattern); spec errors stay per-fence.
      if (!loaded) {
        await ensureVegaLoaded();
        loaded = true;
      }
      svgCache.set(
        key,
        await renderVegaLiteSpec(parseVegaLiteSpec(content), options, {
          variant: "viewer",
          baseFile: baseFileFromEnv(env),
        }),
      );
    } catch (err) {
      if (!loaded) {
        loadFailed = true;
        console.error("[vega-lite] Load error:", err);
      }
      const message = err instanceof Error ? err.message : String(err);
      svgCache.set(key, { error: message });
    }
  }
}

function baseFileFromEnv(env: Record<string, unknown>): string | null {
  const filePath = env?.filePath;
  return typeof filePath === "string" && filePath.length > 0 ? filePath : null;
}

/**
 * Render one fence to viewer HTML from the pre-render cache: a
 * `.vega-lite-block` wrapper whose `data-align` drives alignment (the same
 * mechanism as Mermaid/SMILES), or a `.vega-lite-error-block` fallback.
 * With `fitToWidth=false` the SVG is nested in a `.vega-lite-scroll-content`
 * inner wrapper (the SMILES scroll-mode pattern).
 */
export function renderVegaLiteFence(
  content: string,
  options: Record<string, unknown>,
  env?: Record<string, unknown>,
): string {
  const typed = resolveVegaLiteOptions(options);
  const appTheme = themeSnapshotFromEnv(env) ?? getVegaAppTheme();
  const key = cacheKey(content, appTheme, typed);
  const entry = svgCache.get(key);

  if (entry === undefined) {
    return errorBlock(
      content,
      typed.align,
      "block was not pre-rendered (cache miss)",
    );
  }
  if ("error" in entry) {
    return errorBlock(content, typed.align, entry.error);
  }
  const fitAttribute = typed.fitToWidth ? "" : ' data-fit-to-width="false"';
  // Display size (scale) is applied at emit time on purpose: the render
  // cache key deliberately excludes display-size options (see cacheKey), so
  // the same chart at two scales shares one render.
  const scaledSvg =
    typed.scale === 1 ? entry.svg : scaleSvgString(entry.svg, typed.scale);
  const body = typed.fitToWidth
    ? scaledSvg
    : `<div class="vega-lite-scroll-content">${scaledSvg}</div>`;
  const warnHtml =
    entry.warnings.length > 0
      ? `<p class="vega-lite-warn-msg">${escapeHtml(entry.warnings.join("; "))}</p>`
      : "";
  const warnClass = warnHtml ? " vega-lite-has-warn" : "";
  return `<div class="vega-lite-block${warnClass}" data-align="${typed.align}"${fitAttribute}>${body}${warnHtml}</div>`;
}

function errorBlock(content: string, align: string, message: string): string {
  return (
    `<div class="vega-lite-block vega-lite-error-block" data-align="${align}">` +
    `<pre class="vega-lite-error">${escapeHtml(content.trimEnd())}</pre>` +
    `<p class="vega-lite-error-msg">Vega-Lite rendering failed: ${escapeHtml(message)}</p>` +
    `</div>`
  );
}

/**
 * Render fence content for export/print pipelines (ODT/DOCX call this).
 * Not cached — exports render fresh so the neutral document theme, export
 * font, and current image bytes apply regardless of the viewer cache.
 * The chart's `scale` (fence × layout-cell) is applied here — a
 * viewBox-fitted vector resize of the root SVG — since the render cache
 * deliberately excludes display-size options.
 */
export async function renderVegaLiteSvg(
  content: string,
  options: VegaLiteRenderOptions,
  baseFile: string | null = null,
): Promise<VegaSvgResult> {
  return withScale(
    await renderVegaLiteSpec(parseVegaLiteSpec(content), options, {
      variant: "viewer",
      baseFile,
    }),
    options,
  );
}

/** Export variant: neutral light look + concrete font stack (plan §7/§10). */
export async function renderVegaLiteSvgForExport(
  content: string,
  options: VegaLiteRenderOptions,
  baseFile: string | null = null,
): Promise<VegaSvgResult> {
  return withScale(
    await renderVegaLiteSpec(parseVegaLiteSpec(content), options, {
      variant: "export",
      baseFile,
    }),
    options,
  );
}

/** Typeset-PDF variant: the viewer's theme + the concrete export font
 * (plan §5.5 — the typeset PDF is theme-capable, so `theme=auto` resolves
 * to the active viewer theme instead of the neutral light look). */
export async function renderVegaLiteSvgForTypst(
  content: string,
  options: VegaLiteRenderOptions,
  baseFile: string | null = null,
): Promise<VegaSvgResult> {
  return withScale(
    await renderVegaLiteSpec(parseVegaLiteSpec(content), options, {
      variant: "typst",
      baseFile,
    }),
    options,
  );
}

/** Apply the display-size multiplier to a rendered chart (§6.4/§7.5). */
function withScale(
  result: VegaSvgResult,
  options: VegaLiteRenderOptions,
): VegaSvgResult {
  return options.scale === 1
    ? result
    : { ...result, svg: scaleSvgString(result.svg, options.scale) };
}

export function clearVegaLiteCache(): void {
  svgCache.clear();
}

export { ensureVegaLoaded, VEGA_LITE_OPTIONS_SCHEMA };
