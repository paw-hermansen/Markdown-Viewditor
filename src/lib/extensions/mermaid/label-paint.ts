/**
 * Pin the paint of KaTeX glyph paths inside Mermaid's `<foreignObject>`
 * labels to `fill: currentColor; stroke: none`.
 *
 * Why this pass exists — Mermaid's theme CSS styles nodes and their label
 * contents with id-scoped rules (`#mmd-N …`), which outrank everything
 * KaTeX's stylesheet says, and two of them reach the `<path>` elements of
 * KaTeX's SVG glyphs (the `\sqrt` radical + vinculum, wide accents,
 * extensible arrows):
 *
 * - `#mmd-N .node .katex path { fill: #000; stroke: #000; stroke-width: 1px }`
 *   — flowchart styles, hard-coded black (the agentflow copy of the same
 *   rule uses `${nodeTextColor || textColor}` instead; the hard-coding is an
 *   upstream inconsistency, not a design choice).
 * - `#mmd-N .node rect, …, #mmd-N .node path { fill: mainBkg; … }` — the
 *   generic node-shape rule the `.katex` escape hatch above exists for,
 *   which still wins in diagram/theme combinations without the escape.
 *
 * Label text is HTML and inherits `color` (white in dark themes), but the
 * glyph paths resolve `fill` through those rules: they come out pure black.
 * Black ink reads fine on a light background — the bug hides in light
 * themes — and shows as "darker than the dark background" in dark ones. The
 * added `stroke` (Mermaid's edge gradient in some looks) also outlines
 * KaTeX's filled glyph shapes at `stroke-width: 1px`, fattening them.
 *
 * An inline `style` beats any stylesheet rule (Mermaid's rules carry no
 * `!important`), and `fill: currentColor` resolves to the label's actual
 * text color at paint time — theme-proof, unlike any fixed color. The two
 * values are exactly KaTeX's own CSS contract (`katex.css`:
 * `.katex svg { fill: currentColor; stroke: currentColor }`,
 * `.katex svg path { stroke: none }`), so the pin changes nothing wherever
 * Mermaid's rules do not apply.
 *
 * Scope is deliberately narrow: only `<path>` elements under a `.katex`
 * wrapper inside `<foreignObject>`. Mermaid's own diagram paths must keep
 * their theme paint, and label icons (`fa:fa-*`) are Mermaid's
 * `.label-icon path` business. KaTeX draws glyph shapes as `<path>` only —
 * its delimiters, letters and operators are font glyphs/HTML boxes and are
 * not affected by this bug.
 *
 * Run at cache-fill time and in the export/print render paths (renderer.ts),
 * next to `clampNegativeStrokeWidths`/`normalizeSvgTextOffsets`, and BEFORE
 * `rasterizeMermaidLabelMath`/`convertForeignObjectLabels` — those capture
 * the label markup to PNG and bake in whatever paint is in effect (that
 * capture is where the black square root shipped to users).
 *
 * Regression: `__tests__/label-paint.test.ts`; the upgrade-contract suite
 * pins that Mermaid still emits the black `.node .katex path` rule (if that
 * stops, this pass may be obsolete). See .agents/guides/math-mermaid.md, "Mermaid Label Math
 * Paint".
 */

/** Inline paint pin — values mirror KaTeX's own SVG CSS (see module doc). */
const PAINT_PIN = "fill: currentColor; stroke: none";

/**
 * The pin already applied at the end of an inline `style` attribute. The
 * `(^|;)` gate keeps lookalike declarations (e.g. `background-fill:…`)
 * out of the match.
 */
const PINNED = new RegExp(
  String.raw`(?:^|;)\s*fill\s*:\s*currentColor\s*;\s*stroke\s*:\s*none\s*;?\s*$`,
);

/**
 * Rewrite every KaTeX glyph `<path>` inside `svg`'s foreignObject labels to
 * carry the {@link PAINT_PIN} inline. Returns `svg` unchanged when there is
 * no label math, no DOM (node), or no path needs pinning — and is
 * idempotent.
 */
export function pinLabelMathPaint(svg: string): string {
  // Fast paths: label math is rare, and most diagrams must cost a regex.
  if (!/foreignObject/i.test(svg)) return svg;
  if (!/(class="[^"]*\bkatex\b|<math\b)/i.test(svg)) return svg;
  if (
    typeof document === "undefined" ||
    typeof document.createElement !== "function"
  ) {
    return svg;
  }

  const host = document.createElement("div");
  host.innerHTML = svg;

  let changed = false;
  for (const fo of host.querySelectorAll("foreignObject")) {
    for (const path of fo.querySelectorAll("path")) {
      if (!path.closest(".katex")) continue;
      const style = (path.getAttribute("style") ?? "").trim();
      if (PINNED.test(style)) continue;
      // Appended last on purpose: later declarations win over any earlier
      // fill/stroke in the same style attribute.
      path.setAttribute(
        "style",
        style ? `${style.replace(/;+\s*$/, "")}; ${PAINT_PIN}` : PAINT_PIN,
      );
      changed = true;
    }
  }

  return changed ? host.innerHTML : svg;
}

/* ───────────────────────── label ink floor ───────────────────────── */

/**
 * Leaf formatting elements inside labels whose text color must come from
 * the diagram, never from the app/custom theme. The diagram's own rules
 * color the label WRAPPER (`#id span`, `#id .label`); these leaves have no
 * Mermaid rule of their own and would otherwise INHERIT — and any custom
 * theme rule targeting them directly (`#viewer-content p { color: … }`)
 * beats inheritance and repaints the text in the theme's ink. Measured on
 * the Fall example theme: forest-pinned light-green boxes with Fall's
 * light `--ember-ink` text — unreadable. `span` is deliberately absent:
 * that is the diagram's own text-coloring channel.
 */
const INK_FLOOR_LEAVES = [
  "p",
  "code",
  "strong",
  "em",
  "a",
  "i",
  "b",
  "sub",
  "sup",
];

/**
 * The inline `color` declaration the floor writes onto the
 * `<foreignObject>` root (see {@link pinLabelInkFloor}). An existing
 * `color` in the style attribute is diagram/author intent and wins.
 */
const INK_DECL = /(?:^|;)\s*color\s*:/;

/**
 * The label-ink floor: make every label's text paint in the DIAGRAM's ink
 * — the root rule's `fill` (extracted by `themeTextColorFromSvg`), i.e. the
 * theme the diagram pinned — regardless of what the surrounding app or
 * custom theme says about `p`/`code`/… elements.
 *
 * Two complementary pins, both idempotent:
 *
 * 1. An inline `color` on each `<foreignObject>` — an inheritance floor for
 *    the families whose label HTML carries NO color rule at all (the
 *    sequence-label case). Inline style wins over every stylesheet rule on
 *    the element itself, and nothing inside the label is affected: any
 *    rule targeting any inner element still wins for its subtree, so
 *    legitimately colored labels (journey faces, state edge labels) stay
 *    faithful.
 * 2. A `color: inherit` rule appended to the diagram's OWN `<style>`,
 *    scoped by the diagram's root id, for the leaf formatting elements.
 *    Id-scoped, it outranks custom-theme element rules (`#viewer-content
 *    p`) without `!important` (which would also beat author inline styles),
 *    and it travels with the SVG — viewer, pre-render temp container,
 *    print clone and standalone exports all get it.
 *
 * Run at cache-fill time and in the export paths (renderer.ts
 * `postProcessSvg`), before `pinLabelMathPaint` — KaTeX glyph paths resolve
 * `currentColor` from the label ink this pass floors.
 */
export function pinLabelInkFloor(svg: string, ink: string): string {
  if (!/foreignObject/i.test(svg)) return svg;
  if (!ink) return svg;

  let out = svg.replace(
    /<foreignObject\b([^>]*?)(\/?)>/gi,
    (tag, attrs: string, slash: string) => {
      const styleMatch = /(\sstyle\s*=\s*")([^"]*)(")/i.exec(attrs);
      if (styleMatch) {
        const style = styleMatch[2].trim();
        if (INK_DECL.test(style)) return tag;
        const merged = `${style.replace(/;+\s*$/, "")}; color: ${ink}`;
        return `<foreignObject${attrs.replace(
          styleMatch[0],
          ` style="${merged}"`,
        )}${slash}>`;
      }
      return `<foreignObject${attrs} style="color: ${ink}"${slash}>`;
    },
  );

  // The inheritance floor for the leaf elements. Scoped by the diagram's
  // root id (like every rule Mermaid itself emits) so it outranks
  // app/custom-theme element rules; absent when there is no stylesheet to
  // append to (the foreignObject pin above still applies).
  const rootId = /<svg\b[^>]*\bid="([^"]*)"/i.exec(out)?.[1];
  if (rootId && /<style\b/i.test(out)) {
    const rule = `${INK_FLOOR_LEAVES.map(
      (leaf) => `#${rootId} foreignObject > div ${leaf}`,
    ).join(",\n")} {
  color: inherit;
}`;
    if (!out.includes(`#${rootId} foreignObject > div p`)) {
      out = out.replace(/(<style[^>]*>)/i, `$1\n${rule}\n`);
    }
  }
  return out;
}
