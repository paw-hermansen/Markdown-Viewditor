/**
 * Bake browser-resolved text rendering into an SVG's text elements.
 *
 * Two resolution gaps between browsers and usvg/resvg (the renderers
 * behind the Typst SVG embed and the Linux PNG fallback) live in diagram
 * SVGs, and both were found by measuring real PDFs of the same document:
 *
 * 1. **Font size** — Mermaid's C4 copies `font-size="0.75em"` across
 *    nested elements while its class CSS overrides the attributes with a
 *    non-compounding cascade. Browsers render the cascade (10.5px);
 *    usvg compounds the attribute chain (3.3px). Sizes are baked as the
 *    browser-computed px in an inline `style`, which outranks attributes
 *    and class CSS in every consumer.
 *
 * 2. **Font family** — labels ask for `"Open Sans", sans-serif`; each
 *    engine resolves the generic to a *different* system font
 *    (browser → Cantarell on Linux, usvg → ArialMT), and the glyph
 *    metrics differ enough to change the apparent text size ~10% at
 *    identical em. Generics are resolved to the concrete font the
 *    browser actually renders with (canvas width detection against a
 *    candidate list) and rewritten in place, so the PDF picks the same
 *    face from the system font set.
 *
 * Everything runs in the export's webview — the browser is the oracle by
 * construction. Elements the environment cannot resolve (jsdom: keyword
 * font sizes, no canvas) are left to `svg-normalize.ts`'s fallbacks, and
 * the Rust compile step resolves any surviving generic/unknown family
 * against the real font book (`commands/typst/fonts.rs`
 * `resolve_svg_fonts`) as the
 * hard guarantee — a generic that reaches Typst's SVG font selection
 * falls back to the default *serif* font.
 */
export function bakeSvgTextStyles(svgXml: string): string {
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
    const generics = new GenericResolver();
    for (const el of root.querySelectorAll("text, tspan")) {
      const parts: string[] = [];
      const style = el.getAttribute("style") ?? "";
      const cleaned = style
        .split(";")
        .map((part) => part.trim())
        .filter(
          (part) =>
            part !== "" &&
            !/^font-size\s*:/i.test(part) &&
            !/^font-family\s*:/i.test(part),
        );

      let px: string | null = null;
      try {
        px = window.getComputedStyle(el).fontSize;
      } catch {
        px = null;
      }
      if (px && /^-?[\d.]+px$/.test(px)) {
        parts.push(`font-size:${px}`);
      }

      const family = el.getAttribute("font-family");
      if (family) {
        const resolved = resolveFontFamily(family, generics);
        if (resolved) {
          el.setAttribute("font-family", resolved);
          parts.push(`font-family:${resolved}`);
        }
      }

      if (parts.length > 0) {
        el.setAttribute("style", [...parts, ...cleaned].join(";"));
      }
    }
    return root.outerHTML;
  } finally {
    holder.remove();
  }
}

/** Generic CSS families that resolve differently per engine. */
const GENERIC_FAMILIES = new Set([
  "sans-serif",
  "serif",
  "monospace",
  "system-ui",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "fantasy",
  "cursive",
]);

/**
 * Concrete candidates probed per generic family, most-likely first.
 *
 * Contract with the compile step's resolver:
 * `src-tauri/src/commands/typst/fonts.rs` keeps the same lists in
 * `GENERIC_CANDIDATES`, and a Rust contract test pins the two together —
 * add or reorder a candidate in both places or it fails. (The sans list
 * drifted once: "FreeSans" existed only on the Rust side.)
 */
const GENERIC_CANDIDATES: Record<string, string[]> = {
  "sans-serif": [
    "Arial",
    "Helvetica",
    "Liberation Sans",
    "Nimbus Sans",
    "DejaVu Sans",
    "Noto Sans",
    "Cantarell",
    "Segoe UI",
    "Roboto",
    "Inter",
    "Verdana",
    "Tahoma",
    "Trebuchet MS",
    "Ubuntu",
    "Fira Sans",
    "FreeSans",
    "Open Sans",
  ],
  serif: [
    "Times New Roman",
    "Liberation Serif",
    "Nimbus Roman",
    "DejaVu Serif",
    "Noto Serif",
    "Georgia",
    "FreeSerif",
  ],
  monospace: [
    "Consolas",
    "Liberation Mono",
    "Nimbus Mono PS",
    "DejaVu Sans Mono",
    "Courier New",
    "Ubuntu Mono",
    "Menlo",
  ],
};
// Aliases whose resolution matches a primary generic.
const GENERIC_ALIAS: Record<string, string> = {
  "system-ui": "sans-serif",
  "ui-sans-serif": "sans-serif",
  "ui-serif": "serif",
  "ui-monospace": "monospace",
};

/** Resolves generic families to the concrete font the browser renders. */
export class GenericResolver {
  private cache = new Map<string, string | null>();
  private ctx: CanvasRenderingContext2D | null = null;

  constructor() {
    if (typeof document !== "undefined") {
      this.ctx = document.createElement("canvas").getContext("2d");
    }
  }

  resolve(generic: string): string | null {
    if (this.cache.has(generic)) return this.cache.get(generic)!;
    const result = this.detect(generic);
    this.cache.set(generic, result);
    return result;
  }

  private detect(generic: string): string | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const probe = "mmmmmmmmmmlli";
    const size = "72px";
    ctx.font = `${size} ${generic}`;
    const target = ctx.measureText(probe).width;
    if (!(target > 0)) return null;
    for (const candidate of GENERIC_CANDIDATES[
      GENERIC_ALIAS[generic] ?? generic
    ] ?? []) {
      ctx.font = `${size} "${candidate}"`;
      if (Math.abs(ctx.measureText(probe).width - target) < 0.5)
        return candidate;
    }
    return null;
  }
}

const QUOTED_FAMILY = /^"(.*)"$/;

/** Rewrite generic families in a CSS font list to concrete names. */
export function resolveFontFamily(
  list: string,
  generics: GenericResolver,
): string | null {
  let changed = false;
  const out = list.split(",").map((raw) => {
    const item = raw.trim();
    const quoted = QUOTED_FAMILY.exec(item);
    const name = (quoted ? quoted[1] : item).trim().toLowerCase();
    if (!GENERIC_FAMILIES.has(name)) return item;
    const resolved = generics.resolve(name);
    if (!resolved) return item;
    changed = true;
    return `"${resolved}"`;
  });
  return changed ? out.join(", ") : null;
}
