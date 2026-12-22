/**
 * Shared SVG primitives for the diagram renderers (Mermaid, Vega-Lite,
 * SMILES): the SVG namespace constant and the attribute-number formatter.
 * One home each — these used to be copied per renderer.
 */

/** The SVG namespace URI (`document.createElementNS` first argument). */
export const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Round a computed geometry value to 3 decimals for serialization into an
 * SVG attribute: enough precision for CSS-px geometry, small enough that
 * measurement noise never shows up as `18.800000000000004` in output (and
 * in checked-in exported documents).
 */
export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
