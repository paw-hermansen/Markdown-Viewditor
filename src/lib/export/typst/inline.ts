/**
 * Inline token → Typst markup.
 *
 * Minimal mapping in this commit: text (as `#"…"` string literals — see
 * `esc.ts`), inline code, and line breaks. Emphasis, links, images,
 * footnotes, and the inline-HTML parity set land in the next commit;
 * until then un-mapped emphasis-style markers degrade gracefully to their
 * inner text (the linear walk emits whatever sits between the markers).
 */
import type Token from "markdown-it/lib/token.mjs";
import { stringLiteral, textLiteral } from "./esc";

export async function renderInline(children: Token[]): Promise<string> {
  const parts: string[] = [];
  for (const token of children) {
    switch (token.type) {
      case "text":
        parts.push(textLiteral(token.content));
        break;
      case "code_inline":
        parts.push(`#raw(${stringLiteral(token.content)})`);
        break;
      case "softbreak":
        // A softbreak is whitespace in the rendered output.
        parts.push(" ");
        break;
      case "linebreak":
        parts.push("#linebreak()\n");
        break;
      case "html_inline":
        // Inline-HTML parity lands with the next commit (the task-list
        // checkbox HTML is stripped before we get here — see
        // `stripTaskCheckbox` in blocks.ts).
        break;
      default:
        if (token.children?.length) {
          parts.push(await renderInline(token.children));
        } else if (
          token.content &&
          !token.type.endsWith("_open") &&
          !token.type.endsWith("_close")
        ) {
          parts.push(textLiteral(token.content));
        }
      // *_open/*_close markers of not-yet-mapped styles (emph, strong, …)
      // are skipped — the linear walk still emits their inner tokens, so
      // the text survives unstyled.
    }
  }
  return parts.join("");
}
