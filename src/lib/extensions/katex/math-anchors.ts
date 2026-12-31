import type MarkdownIt from "markdown-it";
import katex from "katex";
import { memoizedKatex } from "./katex-cache";
import { mergeOptions } from "../directive-merge";
import { getDirectiveState, getFenceDirectiveState } from "../directives";
import { RESET, isSourceOnlyFence } from "../fence-options";
import { resolveFenceTokenLayers } from "../fence-resolve";
import { cellAlignFallback } from "../cell-fallback";
import { KATEX_OPTIONS_SCHEMA, resolveMathAlign } from "./renderer";
import { finalizeMathHtml } from "./math-tags";
import { injectDataLine } from "$lib/utils/data-line";
import { recordVisualHtml } from "$lib/utils/visual-source";
import type { MarkdownRenderEnv } from "../types";

/**
 * Wrap `math_block` and `math_inline` renderers to inject `data-line` on math
 * output and apply per-block KaTeX options from directives.
 *
 * Must run AFTER every plugin `.use()` so the katex fence wrapper
 * (installed when `enableFencedBlocks: true`) and the @vscode `math_block`
 * renderer are already in place.
 */
/**
 * Check if directive state contains any non-default values. A `!key` reset
 * (RESET) is "the user reset this key" — not a custom setting — so a
 * reset-only state renders as the plain default path.
 */
function hasNonDefaultDirectives(state: Record<string, unknown>): boolean {
  for (const [key, value] of Object.entries(state)) {
    // `source` is a fence-only flag, not a math rendering option.
    if (key === "source") continue;
    const def = KATEX_OPTIONS_SCHEMA[key];
    if (def && value !== RESET && value !== def.default) return true;
  }
  return false;
}

/**
 * Record a block-math render for the Viewer’s PNG download controller
 * (`collectVisuals` only): the renderer stamps `data-visual-id` and stores
 * the TeX source + resolved options + enclosing layout-cell scale. Inline
 * math is deliberately never recorded.
 */
function recordMathVisual(
  html: string,
  token: { content: string; meta?: unknown },
  options: Record<string, unknown>,
  env: MarkdownRenderEnv,
): string {
  const cellScale = (token.meta as { _cellScale?: unknown } | undefined)
    ?._cellScale;
  return recordVisualHtml(
    html,
    {
      kind: "math",
      source: token.content,
      options: { ...options },
      ...(typeof cellScale === "number" ? { cellScale } : {}),
    },
    env,
  );
}

export function wrapMathAnchorRenderers(md: MarkdownIt): void {
  const mathBlockRule = md.renderer.rules.math_block;
  if (mathBlockRule) {
    md.renderer.rules.math_block = function (tokens, idx, options, env, self) {
      const token = tokens[idx];

      // The one shared resolution path (fence-resolve.ts): directive state
      // at this token's position, with the enclosing layout cell's fallbacks
      // below it — the cell's align governs the cell's content, `$$` display
      // math included (§6.3). `fleqn` is the alias of align=left and stays
      // above the cell fallback.
      const pos = (token.meta?._parentStreamIndex as number | undefined) ?? idx;
      const resolution = resolveFenceTokenLayers(
        token,
        env,
        pos,
        "math",
        KATEX_OPTIONS_SCHEMA,
        { alignAliasKeys: ["fleqn"] },
      );
      const directiveState = resolution.directiveState;
      const hasCellAlign =
        cellAlignFallback(
          KATEX_OPTIONS_SCHEMA,
          resolution.fenceOpts,
          directiveState,
          resolution.cellFallback,
          ["fleqn"],
        ) !== null;

      let html: string;
      if (hasNonDefaultDirectives(directiveState) || hasCellAlign) {
        html = renderMathBlockWithOptions(
          token.content,
          true,
          resolution.options,
        );
      } else {
        // Use the default @vscode renderer.
        html = mathBlockRule(tokens, idx, options, env, self);
      }
      // Equation-number contract (math-tags.ts): leqno numbers move before
      // the formula and numbered blocks get their data-tag stamp.
      html = finalizeMathHtml(html);
      html = recordMathVisual(html, token, resolution.options, env);

      if (token.map) {
        return injectDataLine(html, token.map[0] + 1);
      }
      return html;
    };
  }

  const mathInlineRule = md.renderer.rules.math_inline;
  if (mathInlineRule) {
    md.renderer.rules.math_inline = function (tokens, idx, options, env, self) {
      const token = tokens[idx];

      // Get directive state at this token's parent position.
      const pos = token.meta?._parentStreamIndex as number | undefined;
      const directiveState = getDirectiveState(env, "math", pos);

      const hasDirectives = hasNonDefaultDirectives(directiveState);

      if (hasDirectives) {
        const merged = mergeOptions(KATEX_OPTIONS_SCHEMA, directiveState, {});
        return renderMathInlineWithOptions(token.content, merged);
      }

      return mathInlineRule(tokens, idx, options, env, self);
    };
  }

  const fenceRule = md.renderer.rules.fence;
  if (fenceRule) {
    md.renderer.rules.fence = function (tokens, idx, options, env, self) {
      const token = tokens[idx];
      const info = token.info.trim();
      const lang = info.split(/\s+/)[0].toLowerCase();

      // `{source}` (or `<!-- math: source=true -->`) is plugin-level: show
      // the source instead of typesetting. Delegate to the wrapped rule —
      // fence-plugin.ts renders it as highlighted code and never resolves
      // math options for it. The KaTeX fence wrapper only intercepts the
      // exact bare `math` info, so tag a plain fence to bypass it.
      if (isSourceOnlyFence(info, getFenceDirectiveState(env, info, idx))) {
        const originalInfo = token.info;
        if (originalInfo.trim().toLowerCase() === "math") {
          token.info = `${originalInfo} {source}`;
          try {
            return fenceRule(tokens, idx, options, env, self);
          } finally {
            token.info = originalInfo;
          }
        }
        return fenceRule(tokens, idx, options, env, self);
      }

      // For ```math fences, check for directives, fence attrs, and the
      // enclosing layout cell's align fallback, and apply them.
      if (lang === "math") {
        // The one shared resolution path (fence-resolve.ts). `fleqn` is an
        // alias of align=left, so it counts as an explicit alignment and
        // stays above the cell fallback — the precedence the exporters'
        // buildMathRenderOpts implements.
        const resolution = resolveFenceTokenLayers(
          token,
          env,
          idx,
          "math",
          KATEX_OPTIONS_SCHEMA,
          { warn: true, alignAliasKeys: ["fleqn"] },
        );
        const directiveState = resolution.directiveState;
        const fenceOpts = resolution.fenceOpts;

        const hasDirectives = hasNonDefaultDirectives(directiveState);
        const hasCellAlignFallback =
          cellAlignFallback(
            KATEX_OPTIONS_SCHEMA,
            fenceOpts,
            directiveState,
            resolution.cellFallback,
            ["fleqn"],
          ) !== null;
        // Anything but the bare ```math info takes the options path: the
        // default @vscode renderer matches only the exact "math" info
        // string, so an attributed fence would fall through to a code block.
        const bareMath = token.info.trim().toLowerCase() === "math";

        if (hasDirectives || hasCellAlignFallback || !bareMath) {
          let html = finalizeMathHtml(
            renderMathBlockWithOptions(token.content, true, resolution.options),
          );
          html = recordMathVisual(html, token, resolution.options, env);
          if (token.map) {
            return injectDataLine(html, token.map[0] + 1);
          }
          return html;
        }
        // Bare ```math fence: the default @vscode block renderer. Finalize
        // here too — the formula source itself may carry \tag{…}, and one
        // choke point for "math block output" keeps the contract easy to
        // hold (both passes are idempotent no-ops on untagged math).
        let bareHtml = finalizeMathHtml(
          fenceRule(tokens, idx, options, env, self),
        );
        bareHtml = recordMathVisual(bareHtml, token, resolution.options, env);
        if (token.map) {
          return injectDataLine(bareHtml, token.map[0] + 1);
        }
        return bareHtml;
      }

      const html = fenceRule(tokens, idx, options, env, self);
      if (token.map) {
        return injectDataLine(html, token.map[0] + 1);
      }
      return html;
    };
  }
}

/**
 * Render a math block with per-block options. Wraps the KaTeX output in
 * the same `<p class="katex-block">` the default renderer emits, carrying
 * `data-align` (the viewer CSS right-flushes `align=right`, mirroring
 * KaTeX's own `fleqn` flush-left rule) and, when non-default, a
 * `--katex-font-scale` CSS variable for fontsize.
 */
function renderMathBlockWithOptions(
  latex: string,
  displayMode: boolean,
  options: Record<string, unknown>,
): string {
  const align = resolveMathAlign(options);
  const leqno = options.leqno === true;
  const fontsize = typeof options.fontsize === "number" ? options.fontsize : 1;

  const katexOpts: katex.KatexOptions = {
    displayMode,
    leqno,
    fleqn: align === "left",
    throwOnError: false,
    errorColor: "#cc0000",
  };

  const html = memoizedKatex.renderToString(latex, katexOpts);

  const fontScaleStyle =
    fontsize !== 1 ? ` style="--katex-font-scale: ${fontsize}"` : "";
  return `<p class="katex-block" data-align="${align}"${fontScaleStyle}>${html}</p>`;
}

/**
 * Render inline math with per-block options. Alignment is display-only
 * and ignored here (like `leqno`/`fleqn`); fontsize applies via CSS.
 */
function renderMathInlineWithOptions(
  latex: string,
  options: Record<string, unknown>,
): string {
  const leqno = options.leqno === true;
  const fleqn = resolveMathAlign(options) === "left";
  const fontsize = typeof options.fontsize === "number" ? options.fontsize : 1;

  const katexOpts: katex.KatexOptions = {
    displayMode: false,
    leqno,
    fleqn,
    throwOnError: false,
    errorColor: "#cc0000",
  };

  const html = memoizedKatex.renderToString(latex, katexOpts);

  if (fontsize !== 1) {
    return `<span style="--katex-font-scale: ${fontsize}">${html}</span>`;
  }
  return html;
}
