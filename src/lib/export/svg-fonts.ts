/**
 * Bake browser-computed font sizes into an SVG's text elements.
 *
 * Diagram SVGs (Mermaid's in particular) carry `font-size` in `em`/`ex`
 * *and* duplicate those values across nested elements — while class CSS
 * inside the SVG's own `<style>` block overrides the attributes with a
 * different, non-compounding cascade. Browsers render the cascade result
 * (C4 sublabels resolve to a flat 0.75 × 14px = 10.5px); usvg/resvg read
 * the attribute chain and compound it (3.3px — unreadable). Re-deriving
 * the cascade by hand proved unreliable, so the browser itself is the
 * oracle: the export runs in the webview, the SVG is mounted hidden with
 * its own styles active, and every `text`/`tspan` gets its computed px
 * written into an inline `style` — which outranks attributes and class
 * CSS in every consumer (browsers and usvg alike).
 *
 * Elements whose computed size is not absolute px (jsdom reports
 * keywords like `medium` or raw `em` values) are left untouched —
 * `svg-normalize.ts`'s manual em/ex resolution is the fallback there.
 */
export function bakeSvgFontSizes(svgXml: string): string {
  if (typeof document === "undefined") return svgXml;
  const holder = document.createElement("div");
  // Inline-SVG via the HTML parser: identical DOM in browsers, and unlike
  // DOMParser("image/svg+xml") + importNode it does not trip jsdom's
  // computed-style implementation on XML nodes.
  holder.innerHTML = svgXml;
  const root = holder.firstElementChild;
  if (!root || root.tagName.toLowerCase() !== "svg") return svgXml;
  holder.style.cssText =
    "position:absolute;visibility:hidden;pointer-events:none;left:-99999px;top:0;width:1000px;height:0;overflow:hidden";
  document.body.appendChild(holder);
  try {
    for (const el of root.querySelectorAll("text, tspan")) {
      let px: string;
      try {
        px = window.getComputedStyle(el).fontSize;
      } catch {
        continue;
      }
      if (!/^-?[\d.]+px$/.test(px)) continue;
      const style = el.getAttribute("style") ?? "";
      const cleaned = style
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part !== "" && !/^font-size\s*:/i.test(part));
      cleaned.unshift(`font-size:${px}`);
      el.setAttribute("style", cleaned.join(";"));
    }
    return root.outerHTML;
  } finally {
    holder.remove();
  }
}
