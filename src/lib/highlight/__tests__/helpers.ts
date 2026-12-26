/**
 * Test helpers for the highlight.js registry: highlight on the same language
 * set the renderer uses, and inspect the emitted `.hljs-*` classes.
 */
import hljs from "highlight.js/lib/core";

import { loadHljsLanguages } from "../load";
import { HLJS_COLORS } from "$lib/export/highlight";
import { decodeHtmlEntities } from "$lib/utils/escape";

/** Highlight `code` as `language` using the registered language set. */
export async function highlightWith(
  language: string,
  code: string,
): Promise<string> {
  await loadHljsLanguages();
  return hljs.highlight(code, { language, ignoreIllegals: true }).value;
}

/** Like `highlightWith`, with HTML entities decoded (`->` reads as `->`). */
export async function highlightText(
  language: string,
  code: string,
): Promise<string> {
  return decodeHtmlEntities(await highlightWith(language, code));
}

/**
 * Class attributes of hljs *token* spans (those carrying an `.hljs-*` class),
 * as class-name lists. Sub-language wrapper spans (`class="language-xml"`,
 * emitted where a grammar embeds another, e.g. dockerfile → bash) are not
 * palette tokens and are skipped: they carry no color by contract.
 */
export function spanClassLists(html: string): string[][] {
  const out: string[][] = [];
  for (const m of html.matchAll(/class="([^"]+)"/g)) {
    const classes = m[1].trim().split(/\s+/).filter(Boolean);
    if (classes.some((c) => c.startsWith("hljs-"))) out.push(classes);
  }
  return out;
}

/**
 * Whether one span's own classes resolve to a color, mirroring the first
 * pass of `lookupColor()` in `$lib/export/highlight`: compound scopes are
 * keyed joined (`hljs-title function_` → `hljs-title.function_`), then each
 * class on its own. Anything that resolves here is guaranteed a color in
 * every exporter, without relying on a colored parent.
 */
export function paletteCovers(classes: string[]): boolean {
  const joined = classes.join(".");
  return joined in HLJS_COLORS || classes.some((c) => c in HLJS_COLORS);
}
