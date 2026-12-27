/**
 * highlight.js → plain spans, shared by the document exporters (ODT, DOCX)
 * and the typeset PDF. The default color table is the hardcoded
 * printer-friendly palette — theme-independent by contract for the neutral
 * exporters (see .agents/guides/export-print.md); the typeset PDF passes
 * its own map sampled from the theme's `.hljs-*` rules. ODF-specific span
 * XML stays in `odt/highlight.ts`.
 */
import hljs from "highlight.js";
import { decodeHtmlEntities } from "$lib/utils/escape";
import { applyPrettyText } from "$lib/highlight/pretty/apply";
import type { PrettyMode } from "$lib/types";

export const HLJS_COLORS: Record<string, string> = {
  "hljs-keyword": "#d73a49",
  "hljs-doctag": "#d73a49",
  "hljs-template-tag": "#d73a49",
  "hljs-template-variable": "#d73a49",
  "hljs-type": "#d73a49",
  "hljs-variable.language_": "#d73a49",
  "hljs-deletion": "#d73a49",
  // Third-party grammars may carry their own scopes; `hljs-sorry` marks the
  // Lean 4 attention tokens (`sorry`, `admit`, `#exit`).
  "hljs-sorry": "#d73a49",
  "hljs-title": "#6f42c1",
  "hljs-title.class_": "#6f42c1",
  "hljs-title.class_.inherited__": "#6f42c1",
  "hljs-title.function_": "#6f42c1",
  "hljs-class": "#6f42c1",
  "hljs-function": "#6f42c1",
  "hljs-attr": "#005cc5",
  "hljs-attribute": "#005cc5",
  "hljs-literal": "#005cc5",
  "hljs-meta": "#005cc5",
  "hljs-number": "#005cc5",
  "hljs-operator": "#005cc5",
  "hljs-variable": "#005cc5",
  "hljs-selector-attr": "#005cc5",
  "hljs-selector-class": "#005cc5",
  "hljs-selector-id": "#005cc5",
  "hljs-regexp": "#032f62",
  "hljs-string": "#032f62",
  "hljs-meta .hljs-string": "#032f62",
  "hljs-link": "#032f62",
  "hljs-built_in": "#e36209",
  "hljs-symbol": "#e36209",
  "hljs-comment": "#6a737d",
  "hljs-code": "#6a737d",
  "hljs-formula": "#6a737d",
  "hljs-name": "#22863a",
  "hljs-quote": "#22863a",
  "hljs-selector-tag": "#22863a",
  "hljs-selector-pseudo": "#22863a",
  "hljs-addition": "#22863a",
  "hljs-subst": "#24292e",
  "hljs-params": "#24292e",
  "hljs-punctuation": "#24292e",
  "hljs-tag": "#24292e",
  "hljs-strong": "#24292e",
  "hljs-emphasis": "#24292e",
  "hljs-section": "#005cc5",
  "hljs-bullet": "#735c0f",
};

export interface HljsSpan {
  text: string;
  color: string | null;
}

/**
 * Resolve one span's color the way CSS would. Map keys are selector-shaped:
 * highlight.js emits multi-class attributes (`class="hljs-title function_"`)
 * while palettes key compound selectors (`"hljs-title.function_"`) — matching
 * the raw attribute made every compound token colorless (the "function names
 * lost their color" bug). Match the joined classes first (most specific),
 * then single classes; spans with no own rule inherit their parent's color.
 */
function lookupColor(
  colorMap: Record<string, string>,
  stack: string[],
): string | null {
  for (let i = stack.length - 1; i >= 0; i--) {
    const classes = stack[i].trim().split(/\s+/).filter(Boolean);
    const joined = classes.join(".");
    if (joined in colorMap) return colorMap[joined];
    for (const cls of classes) {
      if (cls in colorMap) return colorMap[cls];
    }
  }
  return null;
}

export function hljsToSpans(
  code: string,
  language: string,
  colorMap: Record<string, string> = HLJS_COLORS,
  pretty: PrettyMode = "off",
): HljsSpan[] {
  let result: { value: string };
  try {
    result = language
      ? hljs.highlight(code, { language })
      : hljs.highlightAuto(code);
  } catch {
    return [{ text: code, color: null }];
  }

  const spans: HljsSpan[] = [];
  const tagRe = /<span class="([^"]+)">|<\/span>|([^<]+)/g;
  const stack: string[] = [];
  let m: RegExpExecArray | null;

  while ((m = tagRe.exec(result.value)) !== null) {
    if (m[2] !== undefined) {
      const classes = stack.flatMap((entry) =>
        entry.trim().split(/\s+/).filter(Boolean),
      );
      spans.push({
        text: applyPrettyText(
          language,
          decodeHtmlEntities(m[2]),
          classes,
          pretty,
        ),
        color: lookupColor(colorMap, stack),
      });
    } else if (m[0] === "</span>") {
      stack.pop();
    } else if (m[1]) {
      stack.push(m[1]);
    }
  }
  return spans;
}

/**
 * Span segments for each source line of `code` — the one highlighting
 * pipeline for every engine. The block is highlighted once and the spans
 * split at newlines, so multi-line constructs (block comments, template
 * strings, heredocs) carry the same colors the screen shows; per-line
 * highlighting re-tokenizes them differently on every line.
 */
export function highlightToLines(
  code: string,
  language: string,
  colorMap: Record<string, string> = HLJS_COLORS,
  pretty: PrettyMode = "off",
): HljsSpan[][] {
  const spans = hljsToSpans(
    code.replace(/\n+$/, ""),
    language,
    colorMap,
    pretty,
  );
  const lines: HljsSpan[][] = [[]];
  for (const span of spans) {
    const segments = span.text.split("\n");
    segments.forEach((segment, idx) => {
      if (idx > 0) lines.push([]);
      if (!segment) return;
      lines[lines.length - 1].push({ text: segment, color: span.color });
    });
  }
  return lines;
}
