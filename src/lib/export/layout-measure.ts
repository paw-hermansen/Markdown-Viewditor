/**
 * Intrinsic width measurement for layout cells with natural tracks.
 *
 * Text has a deterministic width model (`table-widths.ts`), but diagrams,
 * math, images and code blocks only know their natural width once their
 * renderer is prepared. This module keeps the token walk shared; each
 * exporter supplies a `measureBlock` callback that resolves those block
 * widths in page-space pixels without emitting final document markup.
 */
import type Token from "markdown-it/lib/token.mjs";
import {
  measureCell,
  textRunsFromTokens,
  type CellMeasure,
  type WidthMetrics,
} from "./table-widths";

export type LayoutBlockMeasurer = (
  token: Token,
) => Promise<number | null> | number | null;

/** Natural width (px) of a preformatted code block's longest line. */
export function measureCodeBlockWidth(
  content: string,
  textPx: number,
  monoAdvanceEm = 0.62,
): number {
  let widest = 0;
  for (const line of content.replace(/\n$/, "").split("\n")) {
    widest = Math.max(widest, line.length * textPx * monoAdvanceEm);
  }
  return widest;
}

/**
 * Measure one layout cell. Text keeps the existing width model; any block
 * with a known intrinsic width contributes its widest block + chrome.
 */
export async function measureLayoutCell(
  tokens: Token[],
  metrics: WidthMetrics,
  measureBlock: LayoutBlockMeasurer,
): Promise<CellMeasure> {
  const text = measureCell(textRunsFromTokens(tokens), metrics);
  let widestBlock = 0;
  const visit = async (items: Token[]): Promise<void> => {
    for (const token of items) {
      const measured = await measureBlock(token);
      if (measured !== null && measured > widestBlock) {
        widestBlock = measured;
      }
      if (token.children?.length) await visit(token.children);
    }
  };
  await visit(tokens);
  const block = widestBlock > 0 ? widestBlock + metrics.chromePx : 0;
  return {
    min: Math.max(text.min, block),
    pref: Math.max(text.pref, block),
  };
}
