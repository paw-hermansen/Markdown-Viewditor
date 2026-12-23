import {
  RESET,
  extractBraceAttrs,
  parseAttrString,
  validateExplicitFenceOptions,
} from "../fence-options";
import { isExplicit } from "../cell-fallback";
import type { FenceOptionSchema } from "../types";
import type {
  LayoutAlign,
  LayoutContainerOptions,
  LayoutOptionSchema,
  LayoutValign,
} from "./schema";

/**
 * Attribute-layer merge for the layout resolver (plan §3.2) — the ONE
 * place that expresses layout's inherit semantics:
 *
 *  - `explicitLayer` merges raw attribute layers key-by-key (directive →
 *    `:::` / cell): the overlay wins per key, `!key` (`RESET`) clears the
 *    key back to inherit, and an absent key is NEVER filled — it means
 *    "inherit from the tier above" (the `inherit: true` schema marker,
 *    schema.ts). This is deliberately NOT `mergeOptions`, whose
 *    "RESET/missing → schema default" rule would destroy inheritance.
 *  - Tier 1 (container) deliberately does not come through here: its
 *    unmarked schema's defaults ARE the chain's fallback base, so
 *    `mergeOptions` is correct for it and it alone (see schema.ts).
 */

/** Sentinel-free explicit layer: `validateExplicitFenceOptions` output. */
export type ExplicitLayer = Record<string, unknown>;

/**
 * Normalize a raw `{...}` attribute payload (braces optional) to the bare
 * `key=value` string that `parseAttrString` expects.
 */
function normalizeRawAttrs(raw: string | null | undefined): string {
  if (!raw) return "";
  const inner = extractBraceAttrs(raw);
  return inner !== null ? inner : raw.trim();
}

/**
 * Parse one raw `{...}` payload into an explicit layer against `schema`:
 * validated and coerced, but never default-filled.
 */
export function parseLayer(
  raw: string | null | undefined,
  schema: FenceOptionSchema,
): ExplicitLayer {
  return validateExplicitFenceOptions(
    parseAttrString(normalizeRawAttrs(raw)),
    schema,
  );
}

/**
 * The inherit-aware layer merge + projection. Each layer is a raw `{...}`
 * payload (parsed against `schema`) or an already-parsed explicit layer;
 * layers apply in order (directive first, `:::`/cell last).
 *
 * For every schema key:
 *   - `inherit: true` (all Tier 2/3 keys): only explicitly provided values
 *     survive; `!key` (`RESET`) deletes the key — back to inherit; an
 *     absent key stays absent so the resolver falls back up the chain.
 *   - unmarked keys fall back to `def.default` like `mergeOptions` (Tier 1
 *     semantics; no layout tier-2/3 schema uses them today).
 *
 * Returns only the schema's keys with their user-set values — exactly the
 * old `toColumnOptions`/`toCellOptions` shape (an explicit empty string is
 * kept: an invalid `align=up` degrades to `""` through the schema, not to
 * inherit).
 */
export function explicitLayer<T = ExplicitLayer>(
  schema: LayoutOptionSchema,
  ...layers: Array<Record<string, unknown> | string | null | undefined>
): T {
  const out: ExplicitLayer = {};
  for (const layer of layers) {
    const parsed =
      typeof layer === "string" ? parseLayer(layer, schema) : (layer ?? {});
    for (const [key, def] of Object.entries(schema)) {
      const value = parsed[key];
      if (value === RESET) {
        if (def.inherit) delete out[key];
        else out[key] = def.default;
      } else if (value !== undefined) {
        out[key] = value;
      } else if (!def.inherit && out[key] === undefined) {
        out[key] = def.default;
      }
    }
  }
  return out as T;
}

/**
 * Whether a raw layer slot counts as "the user configured it" — the shared
 * `isExplicit` rule (absent/`!key` does not count) plus the empty-string
 * rule (`colN=""` configures nothing). Only the ignored-`colN` warnings use
 * this; `explicitLayer` itself keeps explicit empty strings.
 */
export function isConfigured(
  layer: Record<string, unknown>,
  key: string,
): boolean {
  return isExplicit(layer, key) && String(layer[key]).trim() !== "";
}

/** Tier 1 projection: schema defaults + directive + container, with id. */
export function toContainerOptions(
  merged: Record<string, unknown>,
  id: string,
): LayoutContainerOptions {
  return {
    cols: String(merged.cols),
    gap: Number(merged.gap),
    align: merged.align as LayoutAlign,
    valign: merged.valign as LayoutValign,
    overflow: merged.overflow as LayoutContainerOptions["overflow"],
    border: Boolean(merged.border),
    scale: Number(merged.scale),
    widths: String(merged.widths ?? ""),
    id,
  };
}

/**
 * Extract the container's HTML `id` from its raw `{...}` payload: the
 * `#name` sugar (same id charset as heading `{#custom-id}`) or `id=name`.
 * Container tier only — `#id` on the `<!-- layout: ... -->` directive or a
 * `||| {...}` cell is ignored, because an inherited id would duplicate
 * across grids. Invalid ids warn and drop; `!id` is a no-op.
 */
export function extractContainerId(
  raw: string | null | undefined,
  warnings: string[],
): string {
  const value = parseAttrString(normalizeRawAttrs(raw)).id;
  if (value === undefined || value === false) return "";
  if (typeof value === "boolean") {
    warnings.push('invalid id (use "#my-id" or "id=my-id")');
    return "";
  }
  const id = String(value);
  if (!/^[\w-]+$/.test(id)) {
    warnings.push(`invalid id "${id}" (use letters, digits, "_" and "-")`);
    return "";
  }
  return id;
}
