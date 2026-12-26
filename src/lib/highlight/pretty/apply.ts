/**
 * Class-guided pretty-symbol substitution for code blocks.
 *
 * Display sugar only: the source and the editor keep the real text. The
 * substitution runs **only inside highlight spans that permit it** (names in
 * `hljs-type`/`hljs-keyword` spans, operators in `hljs-operator` spans and
 * unstyled code runs), and never in comments, strings or meta — token
 * boundaries come from the highlighter, so `Nat` inside `NatExpr` or a
 * comment is safe by construction.
 *
 * The same rules drive both surfaces — the Viewer's rendered DOM and the
 * export span pipelines — and the find/replace projection, so a source match
 * for `Nat` highlights the visible `ℕ`.
 */
import hljs from "highlight.js/lib/core";

import type { PrettyMode } from "$lib/types";
import { decodeHtmlEntities } from "$lib/utils/escape";
import { LEAN4_NAMES, LEAN4_OPERATORS } from "./lean4";

export interface PrettyRules {
  /** Identifier → symbol (names mode and up). */
  names: Record<string, string>;
  /** Operator → symbol (names+operators mode). */
  operators: Record<string, string>;
}

const TABLES: Record<string, PrettyRules> = {
  lean4: { names: LEAN4_NAMES, operators: LEAN4_OPERATORS },
};

/** Fence-ID aliases of table languages (fence IDs, not grammar names). */
const TABLE_ALIASES: Record<string, string> = { lean: "lean4" };

export function prettyRulesFor(language: string): PrettyRules | null {
  return TABLES[TABLE_ALIASES[language] ?? language] ?? null;
}

/** Comment/string/meta spans never receive substitutions. */
function isProtected(classes: readonly string[]): boolean {
  return classes.some(
    (c) => c === "hljs-comment" || c === "hljs-string" || c === "hljs-meta",
  );
}

function nameSpans(classes: readonly string[]): boolean {
  return classes.some((c) => c === "hljs-type" || c === "hljs-keyword");
}

function operatorSpans(classes: readonly string[]): boolean {
  // Unstyled code runs count as operator context: the Lean 4 grammar leaves
  // the ASCII comparisons (`<=`, `>=`, `!=`) unstyled, and comments/strings
  // are protected above.
  return classes.length === 0 || classes.some((c) => c === "hljs-operator");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceUsing(
  text: string,
  map: Record<string, string>,
  wholeWords: boolean,
): string {
  const keys = Object.keys(map);
  if (keys.length === 0) return text;
  // Longest first so `->` never eats the head of a longer operator.
  keys.sort((a, b) => b.length - a.length);
  const pattern = keys.map(escapeRegExp).join("|");
  const re = new RegExp(wholeWords ? `\\b(?:${pattern})\\b` : pattern, "g");
  return text.replace(re, (match) => map[match] ?? match);
}

/**
 * Substitute one span's text according to its highlight classes. `classes`
 * may hold plain tokens (`hljs-title`, `function_`) — compound scopes are
 * matched joined first, like `lookupColor()` does for export palettes.
 */
export function applyPrettyText(
  language: string,
  text: string,
  classes: readonly string[],
  mode: PrettyMode,
): string {
  if (mode === "off" || !text) return text;
  const rules = prettyRulesFor(language);
  if (!rules || isProtected(classes)) return text;
  let out = text;
  if (nameSpans(classes)) out = replaceUsing(out, rules.names, true);
  if (mode === "names+operators" && operatorSpans(classes)) {
    out = replaceUsing(out, rules.operators, false);
  }
  return out;
}

export interface ClassedRun {
  text: string;
  classes: string[];
}

/**
 * Highlight `code` as `language` into runs of text paired with their span
 * classes (the class walk `hljsToSpans` does for colors). The runs
 * concatenate to the decoded source text.
 */
export function classedRuns(code: string, language: string): ClassedRun[] {
  if (!language) return [{ text: code, classes: [] }];
  let html: string;
  try {
    html = hljs.highlight(code, { language, ignoreIllegals: true }).value;
  } catch {
    return [{ text: code, classes: [] }];
  }
  const runs: ClassedRun[] = [];
  const stack: string[] = [];
  const tagRe = /<span class="([^"]+)">|<\/span>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[2] !== undefined) {
      const classes = stack
        .flatMap((entry) => entry.trim().split(/\s+/))
        .filter(Boolean);
      runs.push({ text: decodeHtmlEntities(m[2]), classes });
    } else if (m[0] === "</span>") {
      stack.pop();
    } else if (m[1]) {
      stack.push(m[1]);
    }
  }
  return runs;
}

/**
 * Substitute a code block's per-character source map in place. `chars` are
 * the find/replace projection's raw chars (`{ ch, start, end }`, one per
 * visible character); a substituted run collapses to one char per produced
 * character carrying the full source extent, exactly like the escapes and
 * entities the projection already models. The visible text returned by the
 * projection then matches what the Viewer paints, so a source match for
 * `Nat` highlights the visible `ℕ`.
 */
export function applyPrettyToChars<
  T extends { ch: string; start: number; end: number },
>(chars: T[], language: string, mode: PrettyMode): T[] {
  if (mode === "off" || !prettyRulesFor(language)) return chars;
  const text = chars.map((c) => c.ch).join("");
  const runs = classedRuns(text, language);
  const out: T[] = [];
  let offset = 0;
  for (const run of runs) {
    const slice = chars.slice(offset, offset + run.text.length);
    offset += run.text.length;
    const replaced = applyPrettyText(language, run.text, run.classes, mode);
    if (replaced === run.text || slice.length === 0) {
      out.push(...slice);
      continue;
    }
    for (const ch of replaced) {
      out.push({
        ...slice[0],
        ch,
        start: slice[0].start,
        end: slice[slice.length - 1].end,
      });
    }
  }
  // Unlocated tail (scan-run drops): keep whatever is left untouched.
  if (offset < chars.length) out.push(...chars.slice(offset));
  return out;
}

/**
 * Substitute the rendered code blocks under `root` in place. Runs after the
 * Viewer commits a render; spans carry the same classes the exports resolve,
 * so both surfaces show identical text.
 */
export function applyPrettyToCodeBlocks(
  root: ParentNode,
  mode: PrettyMode,
): void {
  if (mode === "off") return;
  for (const code of root.querySelectorAll("code")) {
    const language = Array.from(code.classList)
      .find((c) => c.startsWith("language-"))
      ?.slice("language-".length);
    if (!language || !prettyRulesFor(language)) continue;
    applyPrettyInElement(code, [], language, mode);
  }
}

function applyPrettyInElement(
  element: Element,
  parentClasses: readonly string[],
  language: string,
  mode: PrettyMode,
): void {
  const own = Array.from(element.classList).filter(
    (c) => c.startsWith("hljs") && c !== "hljs",
  );
  const classes = own.length > 0 ? own : parentClasses;
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const replaced = applyPrettyText(
        language,
        node.textContent ?? "",
        classes,
        mode,
      );
      if (replaced !== node.textContent) node.textContent = replaced;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      applyPrettyInElement(node as Element, classes, language, mode);
    }
  }
}
