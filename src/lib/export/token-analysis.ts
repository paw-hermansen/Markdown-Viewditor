import type Token from "markdown-it/lib/token.mjs";
import { findClosing } from "./token-utils";

/**
 * Token-stream analysis shared by every export engine: task-list detection
 * and checkbox extraction, table geometry, text alignment, and the footnote
 * body pre-scan. Pure functions over the markdown-it token stream — the one
 * place these live so ODT, DOCX, and the typeset PDF answer the same
 * questions identically.
 */

/** Does this list-item stream contain task-list items? */
export function detectTaskList(innerTokens: Token[]): boolean {
  let liDepth = 0;
  for (let ti = 0; ti < innerTokens.length; ti++) {
    const t = innerTokens[ti];
    if (t.type === "list_item_open") {
      liDepth++;
      if (liDepth === 1) {
        for (let j = ti + 1; j < innerTokens.length; j++) {
          const inner = innerTokens[j];
          if (inner.type === "list_item_open") {
            const nc = findClosing(innerTokens, j, "list_item_close");
            if (nc >= 0) j = nc;
            continue;
          }
          if (
            inner.type === "bullet_list_open" ||
            inner.type === "ordered_list_open"
          ) {
            const nc = findClosing(
              innerTokens,
              j,
              inner.type.replace("_open", "_close"),
            );
            if (nc >= 0) {
              j = nc;
              continue;
            }
          }
          if (inner.type === "inline") {
            const fc = inner.children?.[0];
            if (
              fc?.type === "html_inline" &&
              fc.content.includes("task-list-item-checkbox")
            ) {
              return true;
            }
            break;
          }
          if (inner.type === "list_item_close") break;
        }
      }
    }
    if (t.type === "list_item_close") liDepth--;
  }
  return false;
}

/**
 * The task-list glyph prefix for one list item's tokens ("☑ " / "☐ "), or
 * "" when the item is not a task item. Only the item's own first inline
 * counts — a nested list's checkboxes are its items', never the parent's.
 */
export function checkboxPrefixOf(liInner: Token[]): string {
  for (const ct of liInner) {
    if (ct.type === "inline") {
      const ch = ct.children;
      if (ch?.[0]?.type === "html_inline") {
        const html = ch[0].content;
        if (
          html.includes("task-list-item-checkbox") &&
          html.includes("checked")
        ) {
          return "\u2611 ";
        }
        if (html.includes("task-list-item-checkbox")) {
          return "\u2610 ";
        }
      }
      break;
    }
  }
  return "";
}

/** Drop the checkbox `html_inline` tokens from an inline's children. */
export function stripCheckbox(children: Token[]): Token[] {
  return children.filter(
    (c) =>
      !(
        c.type === "html_inline" &&
        c.content.includes("task-list-item-checkbox")
      ),
  );
}

/** A cell's/paragraph's `text-align` style value (defaults to left). */
export function parseTextAlign(
  token: Token | undefined,
): "left" | "center" | "right" {
  const style = token?.attrGet("style") ?? "";
  const m = /text-align:\s*(left|center|right)/i.exec(style);
  const value = m?.[1].toLowerCase();
  return value === "center" || value === "right" ? value : "left";
}

/** The column count of the first table row (1 for non-tabular input). */
export function countTableColumns(tokens: Token[]): number {
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type === "tr_open") {
      const closeIdx = findClosing(tokens, i, "tr_close");
      if (closeIdx >= 0) {
        let count = 0;
        for (let j = i; j <= closeIdx; j++) {
          if (tokens[j].type === "th_open" || tokens[j].type === "td_open")
            count++;
        }
        if (count > 0) return count;
      }
    }
  }
  return 1;
}

/** One footnote definition from the stream. */
export interface FootnoteEntry {
  id: string;
  /** The author's label when one exists (DOCX numbering shows it). */
  label: string;
  /** The body tokens, `footnote_anchor` dropped (engines cite their own way). */
  bodyTokens: Token[];
}

/**
 * Every footnote definition in document order (the flat token stream holds
 * them all; duplicate ids keep their first definition). Bodies are handed
 * back as token slices for each engine's own renderer.
 */
export function collectFootnotes(tokens: Token[]): FootnoteEntry[] {
  const entries: FootnoteEntry[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== "footnote_open") continue;
    const id = String(tokens[i].meta?.id ?? tokens[i].meta?.label ?? "");
    const fnClose = findClosing(tokens, i, "footnote_close");
    if (fnClose < 0 || seen.has(id)) continue;
    seen.add(id);
    entries.push({
      id,
      label: String(tokens[i].meta?.label ?? id),
      bodyTokens: tokens
        .slice(i + 1, fnClose)
        .filter((t) => t.type !== "footnote_anchor"),
    });
    i = fnClose;
  }
  return entries;
}
