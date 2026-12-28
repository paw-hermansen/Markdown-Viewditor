import type MarkdownIt from "markdown-it";
import {
  coerceValue,
  parseAttrString,
  validateExplicitFenceOptions,
} from "./fence-options";
import {
  getDirectiveNamespaceForLanguage,
  getExtensionSchema,
} from "./registry";
import type { FenceOptionSchema } from "./types";

/**
 * Pattern to match HTML comment directives:
 *   <!-- namespace: attrs -->
 *
 * Group 1: namespace (word characters and hyphens — extension ids like
 *   "vega-lite" are valid directive namespaces)
 * Group 2: attribute string (rest of line before -->)
 */
const DIRECTIVE_RE = /^<!--\s*([\w-]+)\s*:\s*(.+?)\s*-->$/;

/**
 * Preserve warnings for invalid explicit values without filling omitted keys.
 */
export function warnInvalidExplicitFenceOptions(
  parsed: Record<string, string | number | boolean>,
  schema: FenceOptionSchema,
): void {
  for (const [key, raw] of Object.entries(parsed)) {
    const def = schema[key];
    if (!def || raw === false) continue;

    const { fault } = coerceValue(raw, def);
    switch (fault) {
      case "bare-flag":
        console.warn(
          `fence-options: bare flag "${key}" used on non-boolean type (${def.type}), using default`,
        );
        break;
      case "invalid-boolean":
        console.warn(
          `fence-options: invalid boolean value "${raw}" for "${key}", using default`,
        );
        break;
      case "invalid-number":
        console.warn(
          `fence-options: invalid number value "${raw}" for "${key}", using default`,
        );
        break;
      case "invalid-value":
        console.warn(
          `fence-options: invalid value "${raw}" for "${key}", allowed: ${def.values?.join(", ")}`,
        );
        break;
    }
  }
}

/**
 * Markdown-it core plugin that parses HTML comment directives.
 *
 * Walks all tokens after block parsing. For `html_block` tokens matching
 * `<!-- namespace: attrs -->`, extracts and validates attributes against
 * the extension's fenceOptionsSchema. Builds a cumulative state map
 * stored in `env.directives`.
 *
 * Also annotates `math_inline` child tokens with their parent `inline`
 * token's stream position so renderers can look up directive state.
 */
export function directivePlugin(md: MarkdownIt): void {
  md.core.ruler.push("directives", function (state) {
    const tokens = state.tokens;
    const env = state.env as Record<string, unknown>;

    // Directive state map: tokenStreamIndex → Map<namespace, options>
    const stateMap = new Map<number, Map<string, Record<string, unknown>>>();

    // Cumulative state per namespace (carried forward across tokens).
    const cumulative: Record<string, Record<string, unknown>> = {};

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];

      // Process html_block tokens for directives.
      if (token.type === "html_block") {
        const content = token.content;
        const lines = content.split("\n");
        let modified = false;
        for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
          const line = lines[lineIdx];
          const trimmed = line.trim();
          if (!trimmed) continue;
          const match = DIRECTIVE_RE.exec(trimmed);
          if (!match) continue;

          const namespace = match[1];
          const rawAttrs = match[2];

          // Get the schema for this namespace.
          const schema = getExtensionSchema(namespace);
          if (!schema) {
            continue;
          }

          // Parse and validate attributes.
          const parsed = parseAttrString(rawAttrs);
          warnInvalidExplicitFenceOptions(parsed, schema);
          const validated = validateExplicitFenceOptions(parsed, schema);

          // Update cumulative state.
          if (!cumulative[namespace]) {
            cumulative[namespace] = {};
          }
          for (const [key, value] of Object.entries(validated)) {
            cumulative[namespace][key] = value;
          }

          // Store snapshot at this token index.
          const nsMap = new Map<string, Record<string, unknown>>();
          for (const [ns, state] of Object.entries(cumulative)) {
            nsMap.set(ns, { ...state });
          }
          stateMap.set(i, nsMap);

          // Remove the directive comment line (by index — a substring
          // replace could hit an earlier line carrying the same text).
          lines[lineIdx] = "";
          modified = true;
        }
        if (modified) {
          token.content = lines.join("\n");
        }
        // Clean up empty html_block content.
        if (modified && token.content.trim() === "") {
          token.content = "";
        }
      }

      // Annotate inline token children with parent stream position.
      // This lets math_inline renderers look up directive state.
      if (token.type === "inline" && token.children) {
        for (const child of token.children) {
          if (child.type === "math_inline" || child.type === "math_block") {
            if (!child.meta) child.meta = {};
            child.meta._parentStreamIndex = i;
          }
        }
      }

      // Annotate top-level math_block tokens with their own stream position.
      if (token.type === "math_block") {
        if (!token.meta) token.meta = {};
        token.meta._parentStreamIndex = i;
      }
    }

    // Store the state map in env.
    env.directives = stateMap;
  });
}

const sortedEntriesCache = new WeakMap<
  Map<number, Map<string, Record<string, unknown>>>,
  Array<[number, Map<string, Record<string, unknown>>]>
>();

function sortedDirectiveEntries(
  stateMap: Map<number, Map<string, Record<string, unknown>>>,
): Array<[number, Map<string, Record<string, unknown>>]> {
  let entries = sortedEntriesCache.get(stateMap);
  if (!entries) {
    entries = [...stateMap.entries()].sort((a, b) => a[0] - b[0]);
    sortedEntriesCache.set(stateMap, entries);
  }
  return entries;
}

/**
 * Get the directive state for a namespace at a specific token position.
 * Returns the cumulative state at the latest directive before or at `pos`.
 */
export function getDirectiveState(
  env: Record<string, unknown>,
  namespace: string,
  pos?: number,
): Record<string, unknown> {
  const stateMap = env.directives as
    Map<number, Map<string, Record<string, unknown>>> | undefined;
  if (!stateMap || stateMap.size === 0) return {};

  // If no position specified, return the latest state. Entries arrive in
  // token order; the sorted view is built once per map, not per lookup.
  const entries = sortedDirectiveEntries(stateMap);

  if (pos === undefined) {
    // Return the last entry's state for this namespace.
    for (let i = entries.length - 1; i >= 0; i--) {
      const nsState = entries[i][1].get(namespace);
      if (nsState) return nsState;
    }
    return {};
  }

  // Return the state at the latest directive before or at `pos`.
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i][0] <= pos) {
      const nsState = entries[i][1].get(namespace);
      if (nsState) return nsState;
    }
  }
  return {};
}

/**
 * Directive state for a fence's language namespace at a token position
 * (viewer/parser path). Ordinary fences without an extension namespace get
 * an empty state.
 */
export function getFenceDirectiveState(
  env: Record<string, unknown>,
  language: string,
  pos: number,
): Record<string, unknown> {
  const namespace = getDirectiveNamespaceForLanguage(language);
  return namespace ? getDirectiveState(env, namespace, pos) : {};
}

/**
 * Tracks fenced code block state across consecutive lines.
 * Used by raw-text scanners (directives, layout blocks) to skip directives
 * and `:::`/`|||` markers inside fences.
 */
export interface FenceState {
  inFence: boolean;
  fenceChar: string;
  fenceLen: number;
}

export function isInsideFence(line: string, state: FenceState): boolean {
  const trimmed = line.trimStart();

  if (!state.inFence) {
    // Check for fence opening: ``` or ~~~ (3+ chars)
    const match = trimmed.match(/^(`{3,}|~{3,})/);
    if (match) {
      state.inFence = true;
      state.fenceChar = match[1][0];
      state.fenceLen = match[1].length;
      return false; // Opening line itself is not "inside"
    }
    return false;
  }

  // Check for fence closing: same char, at least same length, only whitespace after
  const match = trimmed.match(/^(`{3,}|~{3,})\s*$/);
  if (
    match &&
    match[1][0] === state.fenceChar &&
    match[1].length >= state.fenceLen
  ) {
    state.inFence = false;
    return false; // Closing line itself is not "inside"
  }

  return true; // Inside a fence
}

/**
 * Build a line-based directive state map from markdown content.
 * Returns sorted entries of [lineNumber, state] where state contains
 * only explicitly-set values (no schema defaults). The line number
 * is the 0-based line where the directive appears.
 *
 * Callers look up the latest entry at or before a token's source
 * line to get the effective directive state at that position.
 *
 * Lines inside fenced code blocks (``` or ~~~) are skipped.
 */
export function extractDirectiveStateMap(
  content: string,
  namespace: string,
): Array<[number, Record<string, unknown>]> {
  const schema = getExtensionSchema(namespace);
  if (!schema) return [];

  const entries: Array<[number, Record<string, unknown>]> = [];
  const cumulative: Record<string, unknown> = {};

  const lines = content.split("\n");
  const fence: FenceState = { inFence: false, fenceChar: "", fenceLen: 0 };
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    if (isInsideFence(lines[lineIdx], fence)) continue;

    const match = DIRECTIVE_RE.exec(lines[lineIdx].trim());
    if (!match) continue;

    if (match[1] !== namespace) continue;

    applyDirectiveAttrs(cumulative, parseAttrString(match[2]), schema);

    // Snapshot the current state at this line.
    entries.push([lineIdx, { ...cumulative }]);
  }

  return entries;
}

export function extractMathDirectiveStateMap(
  content: string,
): Array<[number, Record<string, unknown>]> {
  return extractDirectiveStateMap(content, "math");
}

export type DirectiveStateMap = Array<[number, Record<string, unknown>]>;

/** Per-namespace directive line maps — what the export engines resolve against. */
export interface DirectiveStateMaps {
  math: DirectiveStateMap;
  mermaid: DirectiveStateMap;
  smiles: DirectiveStateMap;
  "vega-lite": DirectiveStateMap;
}

/** The directive line maps for one document, in one call. */
export function buildDirectiveMaps(markdown: string): DirectiveStateMaps {
  return {
    math: extractDirectiveStateMap(markdown, "math"),
    mermaid: extractDirectiveStateMap(markdown, "mermaid"),
    smiles: extractDirectiveStateMap(markdown, "smiles"),
    "vega-lite": extractDirectiveStateMap(markdown, "vega-lite"),
  };
}

/**
 * Apply parsed directive attributes onto a cumulative state object.
 * Only keys the user explicitly set are kept (no schema defaults). `!key`
 * lands as `RESET` — the one reset representation (fence-options.ts), which
 * the merges resolve back to the schema default — so a cumulative state can
 * always answer "did the user set this?" the same way at every layer.
 */
function applyDirectiveAttrs(
  target: Record<string, unknown>,
  parsed: Record<string, string | number | boolean>,
  schema: FenceOptionSchema,
): void {
  const validated = validateExplicitFenceOptions(parsed, schema);
  for (const [key, value] of Object.entries(validated)) {
    target[key] = value;
  }
}

/**
 * Look up the directive state at a given source line from a state map.
 * Returns the state from the latest directive at or before `line`,
 * or an empty object if no directive precedes it.
 */
export function lookupDirectiveState(
  stateMap: Array<[number, Record<string, unknown>]>,
  line: number,
): Record<string, unknown> {
  let result: Record<string, unknown> = {};
  for (const [directiveLine, state] of stateMap) {
    if (directiveLine <= line) {
      result = state;
    } else {
      break;
    }
  }
  return result;
}

/**
 * Directive state for a fence's language namespace from raw-markdown line
 * maps (export path). Ordinary fences without an extension namespace get an
 * empty state.
 */
export function lookupFenceDirectiveState(
  maps: Partial<Record<string, DirectiveStateMap>> | DirectiveStateMaps,
  language: string,
  line: number,
): Record<string, unknown> {
  const namespace = getDirectiveNamespaceForLanguage(language);
  const map = namespace
    ? (maps as Partial<Record<string, DirectiveStateMap>>)[namespace]
    : undefined;
  return map ? lookupDirectiveState(map, line) : {};
}
