/**
 * Typst string-literal emission — the only safe way to embed arbitrary user
 * text in Typst markup.
 *
 * Typst content mode treats a lot of everyday text as syntax: `*`, `_`,
 * backticks, `$`, `<label>`, `@ref`, `~`, `--`/`---` and smart quotes, and
 * above all C-style line and block comments — plain text like `https://…`
 * or an unterminated glob comment would be eaten or fail compilation.
 * Emitting
 * every text token as a string literal makes all of that inert: inside a
 * string only `\` and `"` are special. `#"…"` (markup mode) evaluates to
 * plain text content that still wraps and kerns normally next to `#emph[…]`
 * / `#strong[…]` styling.
 */

/** Escape a value for a Typst string literal (only `\` and `"` are special). */
export function escapeStringLiteral(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** A code-mode string literal, `"…"` — for function arguments (`#raw`, …). */
export function stringLiteral(text: string): string {
  return `"${escapeStringLiteral(text)}"`;
}

/** A markup-mode text literal, `#"…"` — for inline text runs. */
export function textLiteral(text: string): string {
  return `#${stringLiteral(text)}`;
}
