/**
 * Typst source generation — orchestration.
 *
 * Minimal in this commit: the block walk (`blocks.ts`). The theme `#set`
 * preamble (page size/margins/fill, text colors), document metadata, and
 * the asset manifest land with the theme/math/diagram commits; this returns
 * the document body only.
 */
import type Token from "markdown-it/lib/token.mjs";
import { renderTokens } from "./blocks";

export interface TypstDocument {
  /** The Typst source for the document body. */
  main: string;
}

export async function generateTypst(tokens: Token[]): Promise<TypstDocument> {
  return { main: await renderTokens(tokens) };
}
