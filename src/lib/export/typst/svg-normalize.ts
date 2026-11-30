/**
 * Normalize an exported diagram SVG for usvg/resvg semantics — the
 * renderers behind the Typst SVG embed *and* the Linux PNG fallback.
 *
 * Mermaid's own output relies on browser leniency that usvg lacks (both
 * were found by comparing the webview print-clone PDF with the typeset
 * PDF of the same document):
 *
 * - **Ink**: `fill=""` (journey titles) and invalid colors like
 *   `hsl(180, 1.5%, NaN%)` (quadrant chart points) — browsers drop the
 *   attribute and the themed CSS paints white; usvg paints black. Empty,
 *   `currentColor`, NaN-carrying and unparseable paint values become the
 *   diagram ink (`url(#…)` refs, `none`, and valid colors are kept).
 * - **Text units**: `font-size` in `em`/`ex` (C4 sublabels `0.75em`,
 *   journey titles `4ex`) — browsers resolve against the live cascade;
 *   usvg mis-scales them (labels render far too small). The primary fix is
 *   `svg-fonts.ts` `bakeSvgFontSizes` (browser-computed px, applied in
 *   the Mermaid variant chain while the SVG's `<style>` is still live);
 *   the manual em/ex resolution here is the fallback for SVGs that reach
 *   embed un-baked (vega/smiles) and non-browser environments. It is a
 *   best-effort compounding approximation — the bake is the oracle.
 */
import type { TypstBuildContext } from "./context";

/** A paint value usvg cannot reproduce — needs the ink substitution. */
function paintIsBroken(value: string): boolean {
  if (!value || value === "currentColor" || value.includes("NaN")) return true;
  if (value.startsWith("url(") || value === "none") return false;
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function") {
    return !CSS.supports("color", value);
  }
  // No CSS engine (tests): only the known-broken forms above.
  return false;
}

/** Resolve one font-size attribute against an inherited px size. */
function resolveFontSize(value: string, parentPx: number): number | null {
  const em = /^([-\d.]+)em$/.exec(value.trim());
  if (em) return parentPx * parseFloat(em[1]);
  const ex = /^([-\d.]+)ex$/.exec(value.trim());
  if (ex) return parentPx * parseFloat(ex[1]) * 0.5;
  const px = /^([-\d.]+)(?:px)?$/.exec(value.trim());
  if (px) return parseFloat(px[1]);
  return null;
}

export function normalizeSvgForUsvg(svgXml: string, ink: string): string {
  if (typeof DOMParser === "undefined") return svgXml;
  const doc = new DOMParser().parseFromString(svgXml, "image/svg+xml");
  const root = doc.documentElement;
  if (root.tagName.toLowerCase() !== "svg") return svgXml;

  const walk = (el: Element, parentPx: number): void => {
    const sizeAttr = el.getAttribute("font-size");
    let resolved = parentPx;
    if (sizeAttr !== null) {
      const px = resolveFontSize(sizeAttr, parentPx);
      if (px !== null) {
        resolved = px;
        // Rewrite em/ex to absolute px; keep px/unitless untouched.
        if (/em|ex/.test(sizeAttr)) {
          el.setAttribute("font-size", `${Number(px.toFixed(2))}px`);
        }
      }
    }
    for (const prop of ["fill", "stroke"]) {
      const value = el.getAttribute(prop);
      if (value !== null && paintIsBroken(value)) {
        el.setAttribute(prop, ink);
      }
    }
    for (const child of Array.from(el.children)) walk(child, resolved);
  };

  const rootBase =
    resolveFontSize(root.getAttribute("font-size") ?? "", 16) ?? 16;
  walk(root, rootBase);
  return new XMLSerializer().serializeToString(root);
}
