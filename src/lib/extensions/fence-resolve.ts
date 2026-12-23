import type { FenceOptionSchema } from "./types";
import {
  extractBraceAttrs,
  parseAttrString,
  validateExplicitFenceOptions,
} from "./fence-options";
import {
  getDirectiveState,
  warnInvalidExplicitFenceOptions,
} from "./directives";
import { mergeOptions } from "./directive-merge";
import { applyCellFallbacks, type CellFallback } from "./cell-fallback";

/** Minimal fence-token shape the resolver needs. */
export interface FenceTokenLike {
  info?: string;
  meta?: unknown;
}

/** Cell-fallback metadata stamped by the layout resolve pass. */
interface CellFallbackMeta {
  _cellAlign?: unknown;
  _cellScale?: unknown;
  _cellOverflow?: unknown;
}

/** Read the layout-cell fallbacks stamped on a fence token. */
export function cellFallbackFromToken(token: FenceTokenLike): CellFallback {
  const meta = (token.meta ?? null) as CellFallbackMeta | null;
  // The meta values come from ResolvedLayoutCell (layout/plugin.ts stamps
  // them); cast at this one boundary to the typed transport.
  return {
    align: meta?._cellAlign as CellFallback["align"],
    scale: meta?._cellScale as CellFallback["scale"],
    overflow: meta?._cellOverflow as CellFallback["overflow"],
  };
}

export interface FenceOptionResolution {
  /**
   * Final options: explicit fence attrs over positional directive state
   * over schema defaults, with layout-cell fallbacks applied below them.
   */
  options: Record<string, unknown>;
  /** Pre-merge layer: this fence's explicit attrs only. */
  fenceOpts: Record<string, unknown>;
  /** Pre-merge layer: cumulative positional directive state. */
  directiveState: Record<string, unknown>;
  /** Layout-cell fallbacks read from the token meta. */
  cellFallback: CellFallback;
}

export interface ResolveFenceTokenOpts {
  /** Report unknown/invalid attr keys, like the fence renderer does. */
  warn?: boolean;
  /** Option keys that set alignment under another name (e.g. `fleqn`). */
  alignAliasKeys?: readonly string[];
}

/**
 * Resolve one fence token's option layers: `{key=val}` attrs → explicit
 * validation → positional directive-state merge → layout-cell fallbacks.
 */
export function resolveFenceTokenLayers(
  token: FenceTokenLike,
  env: Record<string, unknown>,
  pos: number,
  namespace: string,
  schema: FenceOptionSchema,
  opts: ResolveFenceTokenOpts = {},
): FenceOptionResolution {
  const rawAttrs = extractBraceAttrs((token.info ?? "").trim());
  const parsed = rawAttrs ? parseAttrString(rawAttrs) : {};
  if (opts.warn) warnInvalidExplicitFenceOptions(parsed, schema);
  const fenceOpts = validateExplicitFenceOptions(parsed, schema);
  const directiveState = getDirectiveState(env, namespace, pos);
  const mergedOpts = mergeOptions(schema, directiveState, fenceOpts);
  const cellFallback = cellFallbackFromToken(token);
  const options = applyCellFallbacks(
    schema,
    mergedOpts,
    fenceOpts,
    directiveState,
    cellFallback,
    opts.alignAliasKeys,
  );
  return { options, fenceOpts, directiveState, cellFallback };
}

/**
 * Resolve one fence token's final options (see
 * {@link resolveFenceTokenLayers}).
 *
 * This is the single resolution path shared by the fence renderer
 * (fence-plugin.ts), extension pre-render passes (mermaid/renderer.ts), and
 * ```math fences (katex/math-anchors.ts). A pre-render pass MUST resolve
 * exactly like the fence renderer: it bakes size-derived values into cache
 * keys the fence renderer later looks up, and any drift degrades that lookup
 * to an error block (see `cacheKey` in mermaid/renderer.ts).
 */
export function resolveFenceTokenOptions(
  token: FenceTokenLike,
  env: Record<string, unknown>,
  pos: number,
  namespace: string,
  schema: FenceOptionSchema,
  opts: ResolveFenceTokenOpts = {},
): Record<string, unknown> {
  return resolveFenceTokenLayers(token, env, pos, namespace, schema, opts)
    .options;
}
