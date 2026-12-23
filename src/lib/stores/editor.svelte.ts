import type { EditorState } from "$lib/types";

export const DEFAULT_CONTENT =
  "# Hello World\n\nStart writing markdown here...";

export const editorState = $state<EditorState>({
  content: "",
  cursorLine: 1,
  cursorCol: 1,
  wordCount: 0,
});

let savedContent = $state(editorState.content);

export function updateContent(newContent: string) {
  editorState.content = newContent;
  updateWordCount(newContent);
}

export function updateCursorPosition(line: number, col: number) {
  editorState.cursorLine = line;
  editorState.cursorCol = col;
}

/**
 * Word count for `content`: the number of whitespace-separated words — the
 * old `content.trim().split(/\s+/)` count, but as one allocation-free scan.
 * The split version allocated one string per word of the document on every
 * keystroke (the count runs on every edit), which dominated the keystroke
 * path on large documents.
 *
 * `isWhitespace` mirrors JavaScript's `\s` exactly (WhiteSpace ∪
 * LineTerminator), so the counting rules are unchanged — including `\u00a0`,
 * `\u1680`, `\u2000`-`\u200a`, `\u2028`, `\u2029`, `\u202f`, `\u205f`,
 * `\u3000` and `\ufeff`, and excluding format characters such as `\u200b`.
 */
function isWhitespace(code: number): boolean {
  return (
    (code >= 0x09 && code <= 0x0d) ||
    code === 0x20 ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

export function updateWordCount(content: string) {
  let count = 0;
  let inWord = false;
  for (let i = 0; i < content.length; i++) {
    if (isWhitespace(content.charCodeAt(i))) {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      count++;
    }
  }
  editorState.wordCount = count;
}

export function markSaved(content = editorState.content) {
  savedContent = content;
}

export function getSavedContent(): string {
  return savedContent;
}

// Dirty tracking. `hasUnsavedChanges()` sits on reactive paths (AppLayout's
// `$derived`, file-ops guards), so it must not re-scan the document on every
// check. The result is memoized against the identity of the two strings: a
// check where neither changed since the last one is two pointer compares.
// When something did change, the exact comparison runs once — with V8's
// length fast path a length change (the common case while typing) never
// scans, and equal-length strings fall through to a vectorized memcmp that
// stops at the first difference. That is strictly cheaper than any JS-loop
// content hash while keeping the "content equals saved" state exact, even
// when `editorState.content` is written directly (tab switches) and when the
// content is edited back to the saved baseline.
let checkedContent: string | null = null;
let checkedSaved: string | null = null;
let cachedDirty = false;

export function hasUnsavedChanges(): boolean {
  const content = editorState.content;
  const saved = savedContent;
  if (content === checkedContent && saved === checkedSaved) return cachedDirty;
  checkedContent = content;
  checkedSaved = saved;
  cachedDirty = content !== saved;
  return cachedDirty;
}
