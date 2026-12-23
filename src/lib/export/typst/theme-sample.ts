/**
 * Theme sampling for the Typst preamble.
 *
 * Colors and sizes are read from the *live viewer* (the "resolve from the
 * live viewer" philosophy of `resolvePageBackground` in the print
 * exporter): a hidden probe element with a minimal template of every
 * styled element is mounted inside `#viewer-content`, sampled in one
 * pass, and removed. The probe exists because documents that lack
 * blockquotes/tables/code would otherwise sample `null` — the template
 * guarantees every theme rule has a target, whatever the document
 * contains. "Printer Friendly" needs no special case: it is a regular
 * viewer theme, so the probe resolves it like any other.
 *
 * `buildPreamble` (preamble.ts) turns the sample into Typst `#set`/`#show`
 * rules; the gradient bars here come from `css-gradients.ts`.
 */
import { HLJS_COLORS } from "../highlight";
import { GenericResolver, resolveFontFamily } from "../svg-fonts";
import { parseLinearGradient } from "./css-gradients";
import { cssColorToTypst, isTransparent } from "./inline";
import { resolveViewerPageFill } from "$lib/utils/color";

/**
 * Box chrome of a themed surface (fill-less: the fill lives on the element
 * sample): border, corner radius and padding. Sampled from the probe's
 * computed styles; emission falls back to the established pane defaults
 * when a side is absent (a zero chrome is "unstyled", not "styled zero").
 */
export interface BoxChrome {
  /** CSS `border-top` color (the box sides; the quote's left bar is separate). */
  stroke: string;
  /** CSS `border-top` width (px). */
  strokeWidthPx: number;
  /** CSS `border-top-left-radius` (px). */
  radiusPx: number;
  /** CSS horizontal padding (px). */
  insetXPx: number;
  /** CSS vertical padding (px). */
  insetYPx: number;
}

/**
 * A theme underline/divider bar: a thin horizontal gradient strip
 * (`background-image: linear-gradient(…)` + a px `background-size` height
 * on headings and `hr` — Winter's shimmer bars). Static first frame only.
 */
export interface BarPaint {
  /** Gradient stops left→right, explicit CSS positions 0–100. */
  stops: Array<{ color: string; pos: number }>;
  /** Typst gradient angle in degrees (CSS angle − 90°: 0 = left→right). */
  angleDeg: number;
  /** Bar thickness (the CSS `background-size` height, px). */
  heightPx: number;
}

export interface ThemeSample {
  /** Page fill = the theme background (viewer content → body → white). */
  pageFill: string;
  textFill: string;
  textSizePx: number;
  linkFill: string;
  headingSizesPx: number[];
  headingFills: string[];
  /** Per-level bottom rule (GitHub themes rule h1/h2); null = none. */
  headingBorders: Array<{ color: string; widthPx: number } | null>;
  /** Per-level gradient underline bar (Winter-style); null = none. */
  headingBars: Array<BarPaint | null>;
  /** Per-level heading font stack ("" = inherit the body font). */
  headingFonts: string[];
  /** Per-level `letter-spacing` (px; 0 = none). */
  headingTrackingPx: number[];
  codeInlineColor: string;
  codeInlineFill: string;
  codeBlockColor: string;
  codeBlockFill: string;
  /** Per-token syntax colors sampled from the theme's `.hljs-*` rules. */
  hljsColors: Record<string, string>;
  quoteFill: string;
  /** Blockquote card fill (probe blockquote background). */
  quoteCardFill: string;
  /** Blockquote card chrome (border/radius/padding — the left bar is above). */
  quoteChrome: BoxChrome;
  /** Fenced-code pane chrome (probe pre border/radius/padding). */
  codeChrome: BoxChrome;
  /** Inline-code chip chrome (probe code border/radius/padding). */
  codeInlineChrome: BoxChrome;
  hrStroke: string;
  /** `hr` gradient divider bar (Winter-style shimmer); null = plain rule. */
  hrBar: BarPaint | null;
  /** Table rules and header shading (probe table th/td). */
  tableStroke: string;
  tableStrokeWidthPx: number;
  tableHeaderFill: string;
  /** `<mark>` ink/fill (probe mark) — the mark carries its own colors. */
  markFill: string;
  markInk: string;
  /** Blockquote left rule (probe blockquote border-left). */
  quoteBarFill: string;
  quoteBarWidthPx: number;
  /**
   * Body/code font stacks as the viewer resolves them (CSS generics
   * replaced by concrete faces, comma-joined). Empty = unresolvable;
   * the Rust compile-side book pass guarantees the final lists.
   */
  bodyFont: string;
  codeFont: string;
  /** Frontmatter/skill card chrome (probe .frontmatter-card / .skill-badge). */
  cardFill: string;
  cardStroke: string;
  cardBadgeFill: string;
  cardBadgeInk: string;
  /** Bullet marker glyph (`ul > li::before` content); null = default bullets. */
  bulletMarker: string | null;
  /** Bullet marker ink (`::before` color); transparent = inherited. */
  bulletMarkerFill: string;
  /** `<strong>`/`<em>` accent inks; transparent = inherited body ink. */
  strongFill: string;
  emFill: string;
  /** `li` margin-bottom (px) → list item spacing; 0 = default. */
  listSpacingPx: number;
  /** `img` border-radius (px); 0 = square corners. */
  imgRadiusPx: number;
}

/** Browser-default heading scale (em factors × the 16px body default). */
const DEFAULT_HEADING_PX = [32, 24, 18.72, 16, 13.28, 10.56];

/** Unstyled box chrome — emission keeps the established pane defaults. */
const NO_BOX_CHROME: BoxChrome = {
  stroke: "rgba(0, 0, 0, 0)",
  strokeWidthPx: 0,
  radiusPx: 0,
  insetXPx: 0,
  insetYPx: 0,
};

export const DEFAULT_THEME: ThemeSample = {
  pageFill: "#ffffff",
  textFill: "#000000",
  textSizePx: 16,
  linkFill: "#0000ee",
  headingSizesPx: DEFAULT_HEADING_PX,
  headingFills: Array(6).fill("#000000"),
  headingBorders: Array(6).fill(null),
  headingBars: Array(6).fill(null),
  headingFonts: Array(6).fill(""),
  headingTrackingPx: Array(6).fill(0),
  codeInlineColor: "#000000",
  codeInlineFill: "rgba(0, 0, 0, 0)",
  codeBlockColor: "#000000",
  codeBlockFill: "rgba(0, 0, 0, 0)",
  hljsColors: { ...HLJS_COLORS },
  quoteFill: "#000000",
  quoteCardFill: "rgba(0, 0, 0, 0)",
  quoteChrome: { ...NO_BOX_CHROME },
  codeChrome: { ...NO_BOX_CHROME },
  codeInlineChrome: { ...NO_BOX_CHROME },
  hrStroke: "#808080",
  hrBar: null,
  tableStroke: "#808080",
  tableStrokeWidthPx: 1,
  tableHeaderFill: "rgba(0, 0, 0, 0)",
  markFill: "#ffff00",
  markInk: "#000000",
  quoteBarFill: "#808080",
  quoteBarWidthPx: 4,
  bodyFont: "",
  codeFont: "",
  cardFill: "rgba(0, 0, 0, 0)",
  cardStroke: "#808080",
  cardBadgeFill: "#000000",
  cardBadgeInk: "#ffffff",
  bulletMarker: null,
  bulletMarkerFill: "rgba(0, 0, 0, 0)",
  strongFill: "rgba(0, 0, 0, 0)",
  emFill: "rgba(0, 0, 0, 0)",
  listSpacingPx: 0,
  imgRadiusPx: 0,
};

const PROBE_HTML = [
  "<h1></h1>",
  "<h2></h2>",
  "<h3></h3>",
  "<h4></h4>",
  "<h5></h5>",
  "<h6></h6>",
  "<p><strong></strong><em></em></p>",
  '<a href="#"></a>',
  "<blockquote><p></p></blockquote>",
  "<table><tr><th></th><td></td></tr></table>",
  "<mark></mark>",
  "<code></code>",
  "<ul><li></li></ul>",
  "<img>",
  '<div class="frontmatter-card"><div class="skill-badge"></div></div>',
  // Compound palette keys are CSS *selectors* (`.hljs-title.function_` =
  // two classes): the probe must carry the classes space-separated or the
  // rule cannot match (the sampled value was the inherited ink). The map
  // key rides along in a data attribute; descendant-selector keys
  // (`meta .hljs-string`) can't be sampled standalone — palette default.
  `<pre><code class="hljs">${Object.keys(HLJS_COLORS)
    .filter((cls) => !cls.includes(" "))
    .map(
      (cls) =>
        `<span class="${cls.replace(/\./g, " ")}" data-hljs-key="${cls}"></span>`,
    )
    .join("")}</code></pre>`,
  "<hr>",
].join("");

function num(px: string | undefined, fallback: number): number {
  const n = px ? parseFloat(px) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function color(
  cs: CSSStyleDeclaration | null,
  prop: "color" | "backgroundColor" | "borderTopColor" | "borderLeftColor",
  fallback: string,
): string {
  const value =
    prop === "color"
      ? cs?.color
      : prop === "backgroundColor"
        ? cs?.backgroundColor
        : prop === "borderTopColor"
          ? cs?.borderTopColor
          : cs?.borderLeftColor;
  return value && !isTransparent(value) ? value : fallback;
}

/** Box chrome (border/radius/padding) from a computed style. */
function boxChrome(cs: CSSStyleDeclaration | null): BoxChrome {
  return {
    stroke: cs?.borderTopColor ?? NO_BOX_CHROME.stroke,
    strokeWidthPx: num(cs?.borderTopWidth, 0),
    radiusPx: num(cs?.borderTopLeftRadius, 0),
    insetXPx: num(cs?.paddingLeft, 0),
    insetYPx: num(cs?.paddingTop, 0),
  };
}

/**
 * A `::before` `content` value → the bare marker glyph (quotes and CSS
 * string escapes resolved, trailing separator space dropped); null for
 * `none`/`normal`/anything that is not a string.
 */
export function markerFromContent(content: string | undefined): string | null {
  if (!content) return null;
  const match = /^(["'])([\s\S]*)\1$/.exec(content.trim());
  if (!match) return null;
  const unescaped = match[2].replace(
    /\\([0-9a-fA-F]{1,6})\s?/g,
    (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    },
  );
  const marker = unescaped.replace(/\s+/g, " ").trim();
  return marker === "" ? null : marker;
}

/**
 * A theme underline/divider bar from `background-image` + `background-size`
 * (the bar height is the size's px height). Anything but a thin
 * single-layer linear gradient is not a bar — null.
 */
function barOf(
  cs: CSSStyleDeclaration | null,
  resolveColor: (token: string) => string,
): BarPaint | null {
  const parsed = parseLinearGradient(cs?.backgroundImage ?? "");
  if (!parsed) return null;
  const size = (cs?.backgroundSize ?? "").trim().split(/\s+/);
  const heightPx = size.length >= 2 ? parseFloat(size[1]) : NaN;
  if (!Number.isFinite(heightPx) || heightPx <= 0 || heightPx > 40) return null;
  return {
    stops: parsed.stops.map((s) => ({
      color: resolveColor(s.color),
      pos: s.pos,
    })),
    // CSS angles run clockwise from "to top"; Typst's from left→right.
    angleDeg: parsed.angleCssDeg - 90,
    heightPx,
  };
}

/** Sample the active theme through a one-pass hidden probe. */
export function sampleTheme(viewerContent?: HTMLElement): ThemeSample {
  const mount = viewerContent ?? document.body;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;visibility:hidden;pointer-events:none;width:0;height:0;overflow:hidden";
  probe.innerHTML = PROBE_HTML;
  mount.appendChild(probe);

  try {
    const q = (selector: string): CSSStyleDeclaration | null => {
      const el = probe.querySelector(selector);
      return el ? window.getComputedStyle(el) : null;
    };

    // Page fill: the viewer content's painted background, falling back to
    // the app shell's body background (what the user sees around the
    // column), then white — the resolvePageBackground() contract (shared
    // implementation with the dark-background ink check).
    const pageFill = resolveViewerPageFill(viewerContent);

    // Body/code/heading fonts: the viewer's own stacks, with CSS generics
    // resolved to the concrete faces the browser renders with (the
    // compile-side book pass then guarantees they exist — a generic or
    // missing name falls back to *serif* in Typst).
    const generics = new GenericResolver();
    const fontStack = (selector: string): string => {
      const cs = q(selector);
      const list = cs?.fontFamily ?? "";
      return resolveFontFamily(list, generics) ?? list;
    };

    const headingSizesPx: number[] = [];
    const headingFills: string[] = [];
    const headingBorders: ThemeSample["headingBorders"] = [];
    const headingBars: Array<BarPaint | null> = [];
    const headingFonts: string[] = [];
    const headingTrackingPx: number[] = [];
    // Exotic color tokens (hsl(), color()) normalize through the
    // browser: a scratch span's computed `color` is the used rgb() form.
    const resolveColorToken = (token: string): string => {
      if (cssColorToTypst(token) !== null) return token;
      try {
        const scratch = document.createElement("span");
        scratch.style.color = token;
        if (!scratch.style.color) return token;
        probe.appendChild(scratch);
        return window.getComputedStyle(scratch).color || token;
      } catch {
        return token;
      }
    };
    for (let level = 1; level <= 6; level++) {
      const cs = q(`h${level}`);
      headingSizesPx.push(num(cs?.fontSize, DEFAULT_HEADING_PX[level - 1]));
      headingFills.push(color(cs, "color", DEFAULT_THEME.textFill));
      const widthPx = num(cs?.borderBottomWidth, 0);
      headingBorders.push(
        widthPx > 0
          ? {
              color: cs?.borderBottomColor ?? DEFAULT_THEME.hrStroke,
              widthPx,
            }
          : null,
      );
      headingBars.push(barOf(cs, resolveColorToken));
      headingFonts.push(fontStack(`h${level}`));
      headingTrackingPx.push(num(cs?.letterSpacing, 0));
    }

    // One probe span per hljs token class; querySelector cannot match
    // class names containing dots (hljs-title.function_), so match on the
    // class attribute.
    const hljsColors: Record<string, string> = { ...HLJS_COLORS };
    for (const span of probe.querySelectorAll(
      "pre code.hljs span[data-hljs-key]",
    )) {
      const cls = span.getAttribute("data-hljs-key");
      if (cls && cls in HLJS_COLORS) {
        hljsColors[cls] = color(
          window.getComputedStyle(span),
          "color",
          HLJS_COLORS[cls],
        );
      }
    }

    // Bullet marker glyph + ink from the `::before` pseudo-element (the
    // snowflake/blossom bullets themes paint via `content`). Pseudo
    // computed styles are unavailable in some engines (jsdom) — then the
    // default bullets stand.
    let bulletMarker: string | null = null;
    let bulletMarkerFill = DEFAULT_THEME.bulletMarkerFill;
    const li = probe.querySelector("ul > li");
    if (li) {
      try {
        const before = window.getComputedStyle(li, "::before");
        bulletMarker = markerFromContent(before?.content);
        bulletMarkerFill = before?.color || DEFAULT_THEME.bulletMarkerFill;
      } catch {
        // No pseudo-element styles — default bullets.
      }
    }

    return {
      bodyFont: fontStack("p"),
      codeFont: fontStack("pre code"),
      pageFill,
      textFill: color(q("p"), "color", DEFAULT_THEME.textFill),
      textSizePx: num(q("p")?.fontSize, DEFAULT_THEME.textSizePx),
      linkFill: color(q("a"), "color", DEFAULT_THEME.linkFill),
      headingSizesPx,
      headingFills,
      headingBorders,
      headingBars,
      headingFonts,
      headingTrackingPx,
      codeInlineColor: color(q("code"), "color", DEFAULT_THEME.textFill),
      codeInlineFill:
        (q("code")?.backgroundColor ?? "") || DEFAULT_THEME.codeInlineFill,
      codeBlockColor: color(q("pre code"), "color", DEFAULT_THEME.textFill),
      codeBlockFill:
        (q("pre")?.backgroundColor ?? "") ||
        (q("pre code")?.backgroundColor ?? "") ||
        DEFAULT_THEME.codeBlockFill,
      hljsColors,
      quoteFill: color(q("blockquote p"), "color", DEFAULT_THEME.textFill),
      quoteCardFill:
        (q("blockquote")?.backgroundColor ?? "") || DEFAULT_THEME.quoteCardFill,
      quoteChrome: boxChrome(q("blockquote")),
      codeChrome: boxChrome(q("pre")),
      codeInlineChrome: boxChrome(q("code")),
      hrStroke: color(q("hr"), "borderTopColor", DEFAULT_THEME.hrStroke),
      hrBar: barOf(q("hr"), resolveColorToken),
      tableStroke: color(
        q("table td"),
        "borderTopColor",
        DEFAULT_THEME.tableStroke,
      ),
      tableStrokeWidthPx: num(
        q("table td")?.borderTopWidth,
        DEFAULT_THEME.tableStrokeWidthPx,
      ),
      tableHeaderFill:
        q("table th")?.backgroundColor ?? DEFAULT_THEME.tableHeaderFill,
      markFill: q("mark")?.backgroundColor ?? DEFAULT_THEME.markFill,
      markInk: color(q("mark"), "color", DEFAULT_THEME.markInk),
      quoteBarFill: color(
        q("blockquote"),
        "borderLeftColor",
        DEFAULT_THEME.quoteBarFill,
      ),
      quoteBarWidthPx: num(
        q("blockquote")?.borderLeftWidth,
        DEFAULT_THEME.quoteBarWidthPx,
      ),
      cardFill:
        q("div.frontmatter-card")?.backgroundColor ?? DEFAULT_THEME.cardFill,
      cardStroke: color(
        q("div.frontmatter-card"),
        "borderLeftColor",
        DEFAULT_THEME.cardStroke,
      ),
      cardBadgeFill:
        (q(".skill-badge")?.backgroundColor ?? "") ||
        DEFAULT_THEME.cardBadgeFill,
      cardBadgeInk: color(
        q(".skill-badge"),
        "color",
        DEFAULT_THEME.cardBadgeInk,
      ),
      bulletMarker,
      bulletMarkerFill,
      strongFill: q("strong")?.color ?? DEFAULT_THEME.strongFill,
      emFill: q("em")?.color ?? DEFAULT_THEME.emFill,
      listSpacingPx: num(q("ul > li")?.marginBottom, 0),
      imgRadiusPx: num(q("img")?.borderTopLeftRadius, 0),
    };
  } finally {
    probe.remove();
  }
}

/**
 * Sample the neutral Printer Friendly / Neutral style without switching
 * the app's theme. Used for the PDF output-style policy (`neutral-dark` /
 * `neutral-always` — see `$lib/export/output-style.ts`).
 *
 * The live theme is one `<style id="hljs-theme">` in `document.head`
 * (`utils/theme-css.ts`); the neutral theme file carries the same
 * selectors. For the duration of the synchronous sample the live sheet is
 * out of the DOM (removed and re-inserted at its exact position
 * afterwards — an `media="not all"` disable is ignored by some engines'
 * style resolution) and the neutral CSS is injected after the remaining
 * sheets. No style change is ever painted (one task, no awaits between
 * removal and restore), the viewer never re-renders, and the app's theme
 * state is untouched.
 */
export async function sampleNeutralTheme(
  viewerContent?: HTMLElement,
): Promise<ThemeSample> {
  const mod = await import("$lib/styles/highlight/printer-friendly.css?raw");
  const liveTheme = document.getElementById("hljs-theme");
  const liveNext = liveTheme?.nextSibling ?? null;
  liveTheme?.remove();
  const override = document.createElement("style");
  override.id = "typst-neutral-sample";
  override.textContent = mod.default;
  document.head.appendChild(override);
  try {
    return sampleTheme(viewerContent);
  } finally {
    override.remove();
    if (liveTheme) {
      if (liveNext && liveNext.parentNode === document.head) {
        document.head.insertBefore(liveTheme, liveNext);
      } else {
        document.head.appendChild(liveTheme);
      }
    }
  }
}
