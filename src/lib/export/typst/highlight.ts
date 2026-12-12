/**
 * Code blocks → styled Typst blocks with per-token syntax colors.
 *
 * Tokens are emitted as `#"…"` string literals — deliberately NOT `#raw`:
 *
 * 1. `raw` content cannot take per-token colors without colliding with the
 *    preamble's `raw` show rules (which style markdown inline code), and
 *    `raw` accepts only a `str` — content cannot nest inside it at all.
 * 2. Typst string literals preserve internal whitespace exactly (pinned by
 *    the `string_literals_preserve_internal_whitespace` contract test in
 *    the Rust exporter), so code indentation and tabs survive.
 *
 * Lines join with `#linebreak()` (hljs spans can span lines — each span is
 * split at `\n`). The block is monospaced via DejaVu Sans Mono (the embedded
 * allowlist face in the Rust font runtime — deterministic on every machine)
 * and colored from
 * the theme's sampled `.hljs-*` rules (`ctx.hljsColors`); unstyled tokens
 * inherit the theme's code ink.
 */
import { HLJS_COLORS, hljsToSpans } from "../highlight";
import type { TypstBuildContext } from "./context";
import { textLiteral } from "./esc";
import { cssColorToTypst, isTransparent } from "./inline";

/** Fallback code stack — DejaVu Sans Mono is the embedded allowlist face. */
const CODE_FONT_FALLBACK = ["DejaVu Sans Mono"];

/** Format a font stack as a Typst font list `("A", "B")`. */
function fontList(names: string[]): string {
  const list = names.length > 0 ? names : CODE_FONT_FALLBACK;
  return `(${list.map((name) => JSON.stringify(name)).join(", ")})`;
}

export function renderCodeBlock(
  code: string,
  language: string,
  ctx: TypstBuildContext,
): string {
  // Fences carry trailing newlines — they would render as blank lines.
  const spans = hljsToSpans(code.replace(/\n+$/, ""), language, ctx.hljsColors);

  // Group span segments per source line (spans may contain `\n`).
  const lines: string[][] = [[]];
  for (const span of spans) {
    const segments = span.text.split("\n");
    segments.forEach((segment, i) => {
      if (i > 0) lines.push([]);
      if (!segment) return;
      const color = span.color ? cssColorToTypst(span.color) : null;
      lines[lines.length - 1].push(
        color
          ? `#text(fill: ${color})[${textLiteral(segment)}]`
          : textLiteral(segment),
      );
    });
  }

  const body = lines
    .map((parts) => parts.join(""))
    .join("\n    #linebreak()\n    ");

  const fill = isTransparent(ctx.codeBlockFill)
    ? null
    : cssColorToTypst(ctx.codeBlockFill);
  const ink = isTransparent(ctx.codeBlockColor)
    ? null
    : cssColorToTypst(ctx.codeBlockColor);
  return (
    `#block(${fill ? `fill: ${fill}, ` : ""}inset: 8pt, radius: 4pt, width: 100%)[\n` +
    `  #text(font: ${fontList(ctx.codeFont)}, size: 0.9em${ink ? `, fill: ${ink}` : ""})[\n` +
    `    ${body}\n` +
    `  ]\n` +
    `]`
  );
}

export { HLJS_COLORS };
