import type Token from "markdown-it/lib/token.mjs";

/**
 * Index of the token closing the one at `startIdx`, or -1. Balances nested
 * open/close pairs of the same type, so it skips over inner blocks rather
 * than stopping at the first close.
 */
export function findClosing(
  tokens: Token[],
  startIdx: number,
  closeType: string,
): number {
  const openType = tokens[startIdx].type;
  let depth = 1;
  for (let j = startIdx + 1; j < tokens.length; j++) {
    if (tokens[j].type === openType) depth++;
    if (tokens[j].type === closeType) {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}
