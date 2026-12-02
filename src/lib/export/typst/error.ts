/**
 * Styled error blocks for failed diagram renders — the viewer's error
 * look, identical in the Mermaid and SMILES extensions
 * (`.mermaid-error` / `.smiles-error` in their styles.ts): the escaped
 * source in red mono text inside a red-bordered frame, with a small red
 * message beneath. The reds are fixed by design — the viewer uses fixed
 * error colors, not theme colors. Invalid *math* needs no equivalent:
 * KaTeX's `throwOnError: false` paints its own red error text, which the
 * math raster captures as-is.
 */
import { textLiteral } from "./esc";

export const ERROR_INK = "rgb(204, 0, 0)";
export const ERROR_FILL = "rgb(204, 0, 0, 5%)";

export function renderErrorBlock(
  source: string,
  message: string,
  codeFont: string[] = ["DejaVu Sans Mono"],
): string {
  const lines = source.replace(/\n+$/, "").split("\n");
  const body = lines
    .map((line) => textLiteral(line))
    .join("\n    #linebreak()\n    ");
  return (
    `#block(stroke: 1pt + ${ERROR_INK}, fill: ${ERROR_FILL}, radius: 4pt, inset: 8pt, width: 100%)[\n` +
    `  #text(fill: ${ERROR_INK}, size: 0.9em, font: (${codeFont.map((f) => JSON.stringify(f)).join(", ")}))[\n` +
    `    ${body}\n` +
    `  ]\n` +
    `]\n` +
    // The message sits below and outside the frame (the viewer's look).
    `#text(fill: ${ERROR_INK}, size: 0.85em)[${textLiteral(message)}]`
  );
}
