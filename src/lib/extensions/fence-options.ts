import type { FenceOptionSchema } from "./types";

/**
 * Sentinel value indicating that a non-boolean key should be reset to its
 * schema default. Parsed from `!key` syntax.
 *
 * The one reset representation: every parsed/state layer carries `RESET`
 * (boolean `!key` is simply `false`), and the delete-to-default resolution
 * lives only inside the merges (`mergeOptions`, the layout
 * `mergeExplicitLayers`). Every other consumer treats `RESET` like an
 * absent key (`isExplicit` does), never as "the user set something".
 */
export const RESET: unique symbol = Symbol("RESET");

/** Why a raw attribute value could not be used as given. */
export type CoercionFault =
  "bare-flag" | "invalid-boolean" | "invalid-number" | "invalid-value";

/** One raw attribute value coerced to its schema type. */
export interface CoercedValue {
  /** The schema-typed value, or the schema default when raw was unusable. */
  value: unknown;
  /** Set when raw could not be used as given (callers may warn). */
  fault?: CoercionFault;
}

/**
 * Coerce one raw attribute value to its schema type — the single switch
 * behind every fence/directive option path: booleans from
 * `true/1/false/0`, numbers clamped to `min`/`max`, strings checked against
 * `values`. `!key` (raw `false`) becomes `RESET` for non-boolean keys and
 * `false` for booleans; a bare flag (raw `true`) on a non-boolean key uses
 * the schema default. Unusable input falls back to the schema default with
 * a fault for the caller to report (or ignore).
 */
export function coerceValue(
  raw: string | number | boolean,
  def: FenceOptionSchema[string],
): CoercedValue {
  if (raw === true) {
    return def.type === "boolean"
      ? { value: true }
      : { value: def.default, fault: "bare-flag" };
  }
  if (raw === false) {
    return { value: def.type === "boolean" ? false : RESET };
  }
  switch (def.type) {
    case "boolean": {
      if (typeof raw === "boolean") return { value: raw };
      if (raw === "true" || raw === "1" || raw === 1) return { value: true };
      if (raw === "false" || raw === "0" || raw === 0) return { value: false };
      return { value: def.default, fault: "invalid-boolean" };
    }
    case "number": {
      const num = typeof raw === "number" ? raw : parseFloat(String(raw));
      if (!Number.isFinite(num))
        return { value: def.default, fault: "invalid-number" };
      let clamped = num;
      if (def.min !== undefined && clamped < def.min) clamped = def.min;
      if (def.max !== undefined && clamped > def.max) clamped = def.max;
      return { value: clamped };
    }
    case "string": {
      const str = String(raw);
      if (def.values && !def.values.includes(str)) {
        return { value: def.default, fault: "invalid-value" };
      }
      return { value: str };
    }
    default:
      return { value: raw };
  }
}

// Attribute string patterns.
// Matches: !word, word=value (quoted or unquoted), #id, or bare word
const TOKEN_RE =
  /(?:!([^\s=!]+))|(?:(\w[\w-]*)=(?:"([^"]*)"|'([^']*)'|([^\s}]+)))|(?:#([\w-]+))|(\b[\w][\w-]*)/g;
const NUM_RE = /^-?\d+(\.\d+)?$/;

/**
 * Parse a raw attribute string into a key-value record.
 *
 * Supported forms:
 *   key=value   → { key: value } (string or number)
 *   key         → { key: true }
 *   !key        → { key: false }
 *   #id         → { id: "id" } (same id charset as heading `{#custom-id}`)
 *
 * Numeric values matching `/^-?\d+(\.\d+)?$/` are coerced to number.
 * Values may be quoted with single or double quotes (quotes stripped).
 */
export function parseAttrString(
  raw: string,
): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {};
  if (!raw || !raw.trim()) return result;

  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(raw)) !== null) {
    if (match[1]) {
      // !key → false
      result[match[1]] = false;
    } else if (match[2]) {
      // key=value
      const key = match[2];
      const value = match[3] ?? match[4] ?? match[5] ?? "";
      if (NUM_RE.test(value)) {
        result[key] = parseFloat(value);
      } else {
        result[key] = value;
      }
    } else if (match[6]) {
      // #id → id (last occurrence wins, like any other key)
      result.id = match[6];
    } else if (match[7]) {
      // bare key → true
      result[match[7]] = true;
    }
  }

  return result;
}

/**
 * Extract the {attrs} portion from a fence token's info string.
 * Given info string "smiles {theme=dark width=400}", returns "theme=dark width=400".
 * Returns null if no braces found.
 */
export function extractBraceAttrs(info: string): string | null {
  const start = info.indexOf("{");
  if (start === -1) return null;
  const end = info.lastIndexOf("}");
  if (end === -1 || end <= start) return null;
  return info.slice(start + 1, end).trim();
}

/**
 * The plugin-level `source` flag. Declared in the extension schemas too so
 * `<!-- mermaid: source=true -->` directives validate and accumulate it like
 * any other option; `isSourceOnlyFence` resolves both layers.
 */
export const SOURCE_OPTION: FenceOptionSchema[string] = {
  type: "boolean",
  default: false,
  description: "Show the fence source instead of rendering it",
};

/**
 * Whether a fence shows its source instead of rendering. Explicit `{source}`
 * fence attrs win; otherwise the extension namespace's positional directive
 * state supplies the flag. Handled before extension dispatch
 * (`fence-plugin.ts`) and consulted by pre-render passes, exports, level
 * warnings and the find/replace projection — a source-shown fence is an
 * ordinary code block everywhere.
 */
export function isSourceOnlyFence(
  info: string,
  directiveState?: Record<string, unknown>,
): boolean {
  const raw = extractBraceAttrs(info);
  if (raw !== null) {
    const { source } = parseAttrString(raw);
    if (source !== undefined) {
      return coerceValue(source, SOURCE_OPTION).value === true;
    }
  }
  if (!directiveState) return false;
  const source = directiveState.source;
  if (source === undefined || source === RESET) return false;
  return (
    coerceValue(source as string | number | boolean, SOURCE_OPTION).value ===
    true
  );
}

/**
 * Plugin-level `{source}` mapping: which highlight.js grammar colours the
 * fence source when the attribute is set (absent → plain code). `smiles` has
 * no grammar and stays plain; `dot` gets an entry when its display policy
 * ships with the Graphviz render extension.
 *
 * Shared by the viewer fence renderer (`fence-plugin.ts`) and every exporter
 * so a source-shown fence highlights identically in HTML, DOCX, ODT and the
 * typeset PDF.
 */
const SOURCE_HIGHLIGHT_LANGUAGES: Record<string, string> = {
  math: "latex",
  mermaid: "mermaid",
  "vega-lite": "json",
  vegalite: "json",
};

/**
 * The highlight.js grammar for a `{source}` fence's language, or `null` for
 * plain code (unknown extensions, `smiles`/`smi`).
 */
export function sourceHighlightLanguage(info: string): string | null {
  const lang = info.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return SOURCE_HIGHLIGHT_LANGUAGES[lang] ?? null;
}

/**
 * Validate only explicitly-provided fence attributes against a schema.
 * This does NOT fill defaults for missing keys (the schema merge does that).
 * Used when merging fence attrs with directive state, so that missing keys
 * don't override directive values with schema defaults.
 */
export function validateExplicitFenceOptions(
  parsed: Record<string, string | number | boolean>,
  schema: FenceOptionSchema,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(parsed)) {
    const def = schema[key];
    if (!def) continue;
    result[key] = coerceValue(raw, def).value;
  }
  return result;
}
