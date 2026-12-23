/**
 * Legibility repair passes for Mermaid output: content that paints
 * invisibly regardless of theme (renderer-hard-coded paint, a renderer-
 * hard-coded palette) remapped to the theme's ink / palette. They are NOT
 * styling — they run for every theme, and {@link MermaidThemeResolution.dark}
 * is what tells them which diagrams sit on a dark background (theme.ts owns
 * that contract; renderer.ts runs the passes inside its post-processing
 * chain).
 */
import { FALLBACK_CATEGORY } from "$lib/utils/diagram-colors";
import { schemePalette, type MermaidThemeResolution } from "./theme";

/**
 * Mermaid's C4 renderer hard-codes `#444444` for relationship lines and
 * label text (presentation attributes — themeVariables cannot reach it)
 * while the arrowhead inherits the theme's `textColor`: in dark themes the
 * gray edge/label is barely visible against the background while its head
 * is near-white. Remap the hard-coded paint to the theme's text ink (the
 * head's own color) so edges match their arrowheads. Scoped to C4
 * diagrams — elsewhere `#444444` may be legitimate content.
 */
export function repairC4HardcodedPaint(svg: string, ink: string): string {
  return svg.replace(/(fill|stroke)="#444444"/gi, `$1="${ink}"`);
}

/**
 * Mermaid's timeline hard-codes `stroke="black"` and `#666` strokes/fills
 * for its axes, dotted lines and event text — invisible on dark
 * backgrounds (the "axis and dotted lines nearly black" report). Dark
 * themes remap them to the theme ink; light themes keep black (the
 * intended look there).
 */
export function repairTimelineHardcodedPaint(svg: string, ink: string): string {
  return svg
    .replace(/stroke="black"/gi, `stroke="${ink}"`)
    .replace(/(fill|stroke)="#666"/gi, `$1="${ink}"`);
}

/**
 * d3-scale-chromatic's `schemeTableau10` — the palette Mermaid's sankey
 * renderer hard-codes for node fills and link gradient stops when the
 * diagram source sets no per-node colors (`themeVariables` cannot reach it:
 * sankey is the one family whose palette lives in the renderer). Whatever
 * theme is selected, sankey came out in these ten colors.
 *
 * `remapSankeyPalette` swaps them, in scheme order, for the app's
 * categorical palette — the same colors pie slices and mindmap boxes show —
 * so sankey follows the theme like every other family. Scoped to `app`
 * renders ({@link MermaidThemeResolution.category}): a stock Mermaid theme
 * keeps its upstream look, and user-specified sankey node colors (any value
 * outside this scheme) are never touched.
 */
const SANKEY_D3_PALETTE = [
  "#4e79a7",
  "#f28e2c",
  "#e15759",
  "#76b7b2",
  "#59a14f",
  "#edc948",
  "#b07aa1",
  "#ff9da7",
  "#9c755f",
  "#bab0ab",
];

export function remapSankeyPalette(
  svg: string,
  palette: readonly string[],
): string {
  if (palette.length === 0) return svg;
  let out = svg;
  for (const [index, d3Color] of SANKEY_D3_PALETTE.entries()) {
    out = out.replace(
      new RegExp(d3Color, "gi"),
      palette[index % palette.length],
    );
  }
  return out;
}

/**
 * The categorical palette a render's category-dependent paint (sankey) maps
 * to: the theme-derived wheel, the neutral fixed palette, or nothing
 * (stock themes stay stock) — see {@link MermaidThemeResolution.category}.
 * A universal fixed diagram theme passes its own seed so sankey follows the
 * pinned look like every other family.
 */
export function categoryPaletteFor(
  resolution: MermaidThemeResolution,
): readonly string[] | null {
  if (resolution.category === "stock") return null;
  return resolution.category === "fixed"
    ? FALLBACK_CATEGORY
    : schemePalette(
        resolution.dark,
        resolution.scheme ?? "quiet",
        resolution.lightProjection,
        resolution.seed,
      );
}
