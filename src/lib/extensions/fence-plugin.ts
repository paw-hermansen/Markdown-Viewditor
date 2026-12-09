import type MarkdownIt from "markdown-it";
import {
  RESET,
  extractBraceAttrs,
  parseAttrString,
  validateExplicitFenceOptions,
} from "./fence-options";
import {
  getDirectiveState,
  warnInvalidExplicitFenceOptions,
} from "./directives";
import { listExtensions } from "./registry";
import { mergeOptions } from "./directive-merge";
import { injectDataLine } from "$lib/utils/data-line";
import type { FenceOptionSchema } from "./types";

/**
 * Extension-aware fence renderer plugin. Always registered on the base md
 * instance. Delegates to extensions based on triggerLanguages.
 */
export function extensionFencePlugin(md: MarkdownIt): void {
  const defaultFence =
    md.renderer.rules.fence ||
    function (tokens, idx, options, _env, self) {
      return self.renderToken(tokens, idx, options);
    };

  md.renderer.rules.fence = function (tokens, idx, options, env, self) {
    const token = tokens[idx];
    const info = token.info.trim();
    const lang = info.split(/\s+/)[0].toLowerCase();

    // Check loaded extensions for a fence renderer.
    for (const ext of listExtensions()) {
      if (ext.renderFence && ext.triggerLanguages?.includes(lang)) {
        // Parse {key=val} attributes from info string.
        let fenceOpts: Record<string, unknown> = {};
        const rawAttrs = extractBraceAttrs(info);
        if (rawAttrs && ext.fenceOptionsSchema) {
          const parsed = parseAttrString(rawAttrs);
          warnInvalidExplicitFenceOptions(parsed, ext.fenceOptionsSchema);
          fenceOpts = validateExplicitFenceOptions(
            parsed,
            ext.fenceOptionsSchema,
          );
        }

        // Merge defaults, positional directive state, and this fence's attrs.
        let mergedOpts: Record<string, unknown> = fenceOpts;
        if (ext.fenceOptionsSchema) {
          const directiveState = getDirectiveState(env, ext.id, idx);
          mergedOpts = mergeOptions(
            ext.fenceOptionsSchema,
            directiveState,
            fenceOpts,
          );
          // Cell fallbacks from the enclosing layout cell (plan §6.3/§6.4),
          // the tier below fence attrs and directive state.
          mergedOpts = applyCellFallbacks(
            ext.fenceOptionsSchema,
            mergedOpts,
            fenceOpts,
            directiveState,
            token.meta,
          );
        }

        const rendered = ext.renderFence(token.content, lang, mergedOpts, env);
        if (rendered !== null) {
          // Inject data-line into the first tag for scroll-sync.
          if (token.map) {
            return injectDataLine(rendered, token.map[0] + 1);
          }
          return rendered;
        }
      }
    }

    // Fall through to default.
    return (
      defaultFence(tokens, idx, options, env, self) ??
      self.renderToken(tokens, idx, options)
    );
  };
}

/** Cell-fallback metadata recorded by the layout `layout_resolve` pass. */
interface CellFallbackMeta {
  _cellAlign?: unknown;
  _cellScale?: unknown;
}

function isExplicit(layer: Record<string, unknown>, key: string): boolean {
  const value = layer[key];
  return value !== undefined && value !== RESET;
}

/**
 * Cell-level fallbacks from the enclosing layout cell (plan §6.3/§6.4):
 *
 *  - `align`: the cell's alignment fills in for fences that set `align`
 *    neither as a brace attribute nor through a directive.
 *  - `scale`: the cell's content scale multiplies the fence's display size
 *    (effectiveScale = cellScale × fenceScale) through the extension's
 *    size option — `scale`, or `maxWidth` for Mermaid-style hosts —
 *    clamped to that option's schema range.
 */
function applyCellFallbacks(
  schema: FenceOptionSchema,
  mergedOpts: Record<string, unknown>,
  fenceOpts: Record<string, unknown>,
  directiveState: Record<string, unknown>,
  meta: unknown,
): Record<string, unknown> {
  const fallback = meta as CellFallbackMeta | null | undefined;
  let result = mergedOpts;

  const cellAlign = fallback?._cellAlign;
  if (
    typeof cellAlign === "string" &&
    schema.align &&
    !isExplicit(fenceOpts, "align") &&
    !isExplicit(directiveState, "align")
  ) {
    result = { ...result, align: cellAlign };
  }

  const cellScale = Number(fallback?._cellScale);
  if (Number.isFinite(cellScale) && cellScale > 0 && cellScale !== 1) {
    result = scaleDisplayOption(schema, result, cellScale);
  }
  return result;
}

/** Multiply the extension's display-size option by `cellScale` (clamped). */
function scaleDisplayOption(
  schema: FenceOptionSchema,
  mergedOpts: Record<string, unknown>,
  cellScale: number,
): Record<string, unknown> {
  const key =
    schema.scale?.type === "number"
      ? "scale"
      : schema.maxWidth?.type === "number"
        ? "maxWidth"
        : null;
  if (!key) return mergedOpts;
  const def = schema[key];
  const base = Number(mergedOpts[key]);
  let scaled = (Number.isFinite(base) ? base : Number(def.default)) * cellScale;
  if (typeof def.min === "number") scaled = Math.max(def.min, scaled);
  if (typeof def.max === "number") scaled = Math.min(def.max, scaled);
  return { ...mergedOpts, [key]: scaled };
}
