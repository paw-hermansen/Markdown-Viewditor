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
 * `buildPreamble` turns the sample into Typst `#set`/`#show` rules: the
 * page setup (`paper: "a4", margin: 10mm`, fill = the theme background —
 * full-bleed including the margin ring) plus text/link/heading/code/
 * quote/hr colors. Rules for transparent or untranslatable colors are
 * omitted (a wrong color is worse than the default). Font selection is
 * deliberately not emitted here — bundled-font choice is plan §12.1.
 */
import { HLJS_COLORS } from "../highlight";
import { GenericResolver, resolveFontFamily } from "../svg-fonts";
import { cssColorToTypst, isTransparent } from "./inline";
import { resolveViewerPageFill } from "$lib/utils/color";
import type { PdfHeaderFooterMode } from "$lib/types";
import { textLiteral } from "./esc";
import { pxToPt } from "./geometry";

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

/* ─────────────────────── gradient bar parsing ─────────────────────── */

/** Split a CSS value list on top-level commas (parens nest). */
function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of input) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

/** CSS gradient angle (`to …` syntax or deg) → CSS degrees; null = unknown. */
function gradientAngleCss(first: string): number | null {
  const t = first.trim().toLowerCase();
  if (t === "") return 180;
  const deg = /^(-?[\d.]+)deg$/.exec(t);
  if (deg) return parseFloat(deg[1]);
  const to =
    /^to\s+(top|right|bottom|left)(?:\s+(top|right|bottom|left))?$/.exec(t);
  if (!to) return null;
  const sides = [to[1], to[2]].filter(Boolean).sort().join(" ");
  const table: Record<string, number> = {
    bottom: 180,
    left: 270,
    right: 90,
    top: 0,
    "bottom right": 135,
    "bottom left": 225,
    "right top": 45,
    "left top": 315,
  };
  return table[sides] ?? null;
}

/** One gradient stop: a color token plus an optional %/px position. */
function parseStop(arg: string): {
  color: string;
  posPercent: number | null;
  posPx: number | null;
} | null {
  const trimmed = arg.trim();
  const fn = /^((?:rgba?|hsla?)\([^)]*\))\s*(.*)$/i.exec(trimmed);
  const word = /^([#\w]+)\s*(.*)$/.exec(trimmed);
  const match = fn ?? word;
  if (!match) return null;
  const rest = match[2].trim();
  if (rest === "") return { color: match[1], posPercent: null, posPx: null };
  // Positions are percentages or px — other forms (deg, calc) are
  // "never guess".
  const percent = /^(-?[\d.]+)%$/.exec(rest);
  if (percent) {
    const value = parseFloat(percent[1]);
    if (!Number.isFinite(value) || value < 0 || value > 100) return null;
    return { color: match[1], posPercent: value, posPx: null };
  }
  const px = /^(-?[\d.]+)px$/.exec(rest);
  if (px) {
    const value = parseFloat(px[1]);
    if (!Number.isFinite(value) || value < 0) return null;
    return { color: match[1], posPercent: null, posPx: value };
  }
  return null;
}

/**
 * CSS stop distribution: missing runs interpolate between neighbors, the
 * ends clamp to 0%/100% (outside the explicit stops the gradient stays
 * solid).
 */
function distributePositions(positions: Array<number | null>): number[] {
  const out = positions.slice();
  for (let i = 0; i < out.length;) {
    if (out[i] !== null) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && out[j] === null) j++;
    const start = i === 0 ? 0 : (out[i - 1] as number);
    const end = j === out.length ? 100 : (out[j] as number);
    const run = j - i;
    const from = i === 0 ? 1 : 0;
    const to = j === out.length ? run - 1 : run;
    for (let k = from; k < to; k++) {
      out[i + k] = start + ((end - start) * (k + 1)) / (run + 1);
    }
    if (i === 0) out[0] = 0;
    if (j === out.length) out[out.length - 1] = 100;
    i = j;
  }
  return out as number[];
}

/** The stop list of a gradient call's arguments (positionals after the shape/angle). */
function parseGradientStops(args: string[]): Array<{
  color: string;
  posPercent: number | null;
  posPx: number | null;
}> | null {
  if (args.length < 2) return null;
  const stops = [];
  for (const arg of args) {
    const stop = parseStop(arg);
    if (!stop) return null;
    stops.push(stop);
  }
  return stops;
}

/** The positional arguments of a `name(…)` call inside a layer value. */
function callArgs(value: string, name: string): string[] | null {
  const trimmed = value.trim();
  const open = trimmed.indexOf("(");
  if (open < 0) return null;
  if (trimmed.slice(0, open).trim().toLowerCase() !== name) return null;
  let depth = 0;
  let end = -1;
  for (let i = open; i < trimmed.length; i++) {
    if (trimmed[i] === "(") depth++;
    else if (trimmed[i] === ")") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;
  return splitTopLevel(trimmed.slice(open + 1, end));
}

/**
 * Parse a computed `background-image: linear-gradient(…)` into explicit
 * stops (CSS distribution rules applied) and the CSS angle. Colors stay
 * raw CSS tokens (converted at emission); anything untranslatable —
 * radial gradients, mixed position units, out-of-range stops — returns
 * null (a wrong bar is worse than no bar).
 */
export function parseLinearGradient(value: string): {
  stops: Array<{ color: string; pos: number }>;
  angleCssDeg: number;
} | null {
  const args = callArgs(value, "linear-gradient");
  if (!args || args.length === 0) return null;

  let angleCssDeg = gradientAngleCss(args[0]);
  const stopArgs = angleCssDeg === null ? args : args.slice(1);
  if (angleCssDeg === null) angleCssDeg = 180;
  const raw = parseGradientStops(stopArgs);
  if (!raw) return null;
  // Bars are thin strips with percentage stops — a px extent cannot be
  // mapped onto the strip ("never guess").
  if (raw.some((s) => s.posPx !== null)) return null;

  const positions = distributePositions(raw.map((s) => s.posPercent));
  // Typst requires the first stop at 0% and the last at 100% — matching
  // CSS's solid extension beyond explicit stops (prepend/append the end
  // colors when the explicit stops start late or end early).
  const stops = raw.map((s, i) => ({ color: s.color, pos: positions[i] }));
  if (stops[0].pos > 0) stops.unshift({ color: stops[0].color, pos: 0 });
  if (stops[stops.length - 1].pos < 100) {
    stops.push({ color: stops[stops.length - 1].color, pos: 100 });
  }
  return { stops, angleCssDeg };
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

/** Concrete family names of a CSS font stack (generics stripped). */
export function fontNames(stack: string): string[] {
  return stack
    .split(",")
    .map((part) => part.trim().replace(/^["']|["']$/g, ""))
    .filter(
      (name) => name !== "" && !GENERIC_FAMILY_RE.test(name.toLowerCase()),
    );
}

/** A CSS font stack → a Typst font list `("A", "B")`, or "" when empty. */
function fontList(stack: string): string {
  const names = fontNames(stack);
  if (names.length === 0) return "";
  return `(${names.map((name) => JSON.stringify(name)).join(", ")})`;
}

/** Page setup extras for `buildPreamble` (the "Header & footer" option). */
export interface PreambleOptions {
  /** Page furniture mode (default `"none"` — today's bare page). */
  headerFooter?: PdfHeaderFooterMode;
  /** Document title for the `"full"` header (string-literal escaped). */
  title?: string;
}

/**
 * Page margins + header/footer arguments for the `#set page` rule.
 *
 * The furniture is baked into the PDF — system print dialogs add no
 * header/footer of their own to a ready-made PDF (verified per platform:
 * the portal/GTK dialogs have no such feature, macOS's
 * `NSPrintHeaderAndFooter` is an app-side NSView-printing feature the
 * PDFKit panel does not expose, and Chromium's "Headers and footers" is
 * generated for web content). The title goes through `esc.ts` string
 * literals (contract §1); the date reads `datetime.today()` — the
 * compile-side injectable clock (contract §6, `compile_typst_to_bytes_at`
 * pins it), never a raw generator-side clock.
 */
function pageFurniture(
  sample: ThemeSample,
  mode: PdfHeaderFooterMode,
  title: string | undefined,
): { margin: string; args: string } {
  if (mode === "none") return { margin: "10mm", args: "" };
  const ink = fill(sample.textFill) ?? "rgb(0, 0, 0)";
  // `context` around both: `counter(page)` and `datetime.today()` are
  // contextual (the latter reads the Rust side's injectable clock).
  // `counter(page).final()` is the counter's *array* value — `.first()`
  // renders the total.
  const footer = `footer: context align(center, text(size: 8pt, fill: ${ink})[#counter(page).display() / #counter(page).final().first()])`;
  if (mode === "pages") {
    return {
      margin: "(x: 10mm, top: 10mm, bottom: 16mm)",
      args: `, ${footer}`,
    };
  }
  // "full": title (left) + date (right) in the header, page numbers below.
  // Cells carry their own `text` styling — a grid (block) must not sit
  // inside a `text` (inline) wrapper.
  const titleCell = `text(size: 8pt, fill: ${ink})[${title ? textLiteral(title) : ""}]`;
  const dateCell = `align(right, text(size: 8pt, fill: ${ink})[#datetime.today().display("[year]-[month]-[day]")])`;
  const header = `header: context grid(columns: (1fr, auto), gutter: 8pt, ${titleCell}, ${dateCell})`;
  return {
    margin: "(x: 10mm, top: 18mm, bottom: 16mm)",
    args: `, ${header}, ${footer}`,
  };
}

const GENERIC_FAMILY_RE =
  /^(sans-serif|serif|monospace|system-ui|ui-|fantasy|cursive)/;

/** CSS color → a Typst `rgb(…)` call, or null to skip the rule. */
function fill(css: string): string | null {
  return isTransparent(css) ? null : cssColorToTypst(css);
}

/**
 * Accent ink (`strong`/`em`): like `fill`, but skipped when the sampled
 * value is just the inherited body ink (an unstyled `strong` inside `p`
 * samples `p`'s ink — a rule would be a no-op at best).
 */
function fillAccent(css: string, bodyInk: string): string | null {
  if (isTransparent(css) || css === bodyInk) return null;
  return cssColorToTypst(css);
}

/**
 * `#line` stroke for a sampled gradient bar: thickness + a linear
 * gradient (`1pt + gradient.linear(…)` is valid stroke syntax — the
 * gradient docs' own example). Stops carry explicit positions (CSS
 * distribution was applied at sampling; Typst requires 0%/100% ends).
 */
export function barStrokeTypst(bar: BarPaint): string {
  return (
    `${pxToPt(bar.heightPx).toFixed(2)}pt + ` +
    gradientLinearTypst(bar.stops, bar.angleDeg)
  );
}

/** Explicit gradient stops as `gradient.linear(…)` positional args. */
function gradientStopsArg(
  stops: Array<{ color: string; pos: number }>,
): string {
  return stops
    .map((s) => {
      const color = cssColorToTypst(s.color) ?? "rgb(0, 0, 0, 0)";
      return `(${color}, ${s.pos.toFixed(2)}%)`;
    })
    .join(", ");
}

/** A Typst `gradient.linear(…)` paint (angle in Typst degrees). */
function gradientLinearTypst(
  stops: Array<{ color: string; pos: number }>,
  angleDeg: number,
): string {
  return `gradient.linear(${gradientStopsArg(stops)}, angle: ${angleDeg.toFixed(2)}deg)`;
}

/**
 * `inset` + `radius` (+ `stroke`) args for a sampled box chrome, falling
 * back to the established pane defaults when the theme samples nothing
 * (a zero chrome is "unstyled", not "styled to zero" — the code pane's
 * `inset: 8pt, radius: 4pt` look predates the probe and stays).
 */
export function chromeArgs(
  chrome: BoxChrome,
  fallback: { inset: string; radius: string },
): string[] {
  const args: string[] = [];
  const stroke = chrome.strokeWidthPx > 0 ? fill(chrome.stroke) : null;
  if (stroke) {
    args.push(
      `stroke: ${pxToPt(chrome.strokeWidthPx).toFixed(2)}pt + ${stroke}`,
    );
  }
  if (chrome.insetXPx > 0 || chrome.insetYPx > 0) {
    args.push(
      chrome.insetXPx === chrome.insetYPx
        ? `inset: ${pxToPt(chrome.insetXPx).toFixed(2)}pt`
        : `inset: (x: ${pxToPt(chrome.insetXPx).toFixed(2)}pt, y: ${pxToPt(
            chrome.insetYPx,
          ).toFixed(2)}pt)`,
    );
  } else {
    args.push(`inset: ${fallback.inset}`);
  }
  args.push(
    chrome.radiusPx > 0
      ? `radius: ${pxToPt(chrome.radiusPx).toFixed(2)}pt`
      : `radius: ${fallback.radius}`,
  );
  return args;
}

/** Compose the Typst `#set`/`#show` preamble for a sampled theme. */
export function buildPreamble(
  sample: ThemeSample,
  opts: PreambleOptions = {},
): string {
  const rules: string[] = [];

  const furniture = pageFurniture(
    sample,
    opts.headerFooter ?? "none",
    opts.title,
  );
  const pageFill = fill(sample.pageFill) ?? "rgb(255, 255, 255)";
  rules.push(
    `#set page(paper: "a4", margin: ${furniture.margin}, fill: ${pageFill}${furniture.args})`,
  );

  const textFill = fill(sample.textFill);
  const bodyFont = fontList(sample.bodyFont);
  rules.push(
    `#set text(${bodyFont ? `font: ${bodyFont}, ` : ""}size: ${pxToPt(sample.textSizePx).toFixed(2)}pt${
      textFill ? `, fill: ${textFill}` : ""
    })`,
  );

  const linkFill = fill(sample.linkFill);
  if (linkFill) rules.push(`#show link: set text(fill: ${linkFill})`);

  for (let level = 1; level <= 6; level++) {
    const headingFill = fill(sample.headingFills[level - 1]);
    // Per-level fonts/tracking ride on the same set rule (the sampled
    // Georgia-style heading faces, Winter's letter-spacing). Font lists
    // go through the compile-side book pass like the body list.
    const fontListNames = fontNames(sample.headingFonts[level - 1]);
    const bodyNames = fontNames(sample.bodyFont);
    const font =
      fontListNames.length > 0 &&
      fontListNames.join("\u0000") !== bodyNames.join("\u0000")
        ? `, font: (${fontListNames.map((name) => JSON.stringify(name)).join(", ")})`
        : "";
    const trackingPx = sample.headingTrackingPx[level - 1];
    const tracking =
      trackingPx > 0 ? `, tracking: ${pxToPt(trackingPx).toFixed(2)}pt` : "";
    rules.push(
      `#show heading.where(level: ${level}): set text(size: ${pxToPt(
        sample.headingSizesPx[level - 1],
      ).toFixed(
        2,
      )}pt${headingFill ? `, fill: ${headingFill}` : ""}${font}${tracking})`,
    );
  }

  const inlineColor = fill(sample.codeInlineColor);
  // Inline code renders as `#raw`, which would otherwise pick Typst's
  // built-in raw font (DejaVu Sans Mono) instead of the viewer's
  // `--font-mono`. The viewer shows inline and block code in the same
  // stack — pin raw to the sampled code stack so one document never
  // carries two mono families (TEST-PLAN 9.1, the review runner's font
  // gate).
  const codeFont = fontList(sample.codeFont);
  if (codeFont) rules.push(`#show raw: set text(font: ${codeFont})`);
  if (inlineColor)
    rules.push(`#show raw.where(block: false): set text(fill: ${inlineColor})`);
  const inlineFill = fill(sample.codeInlineFill);
  if (inlineFill) {
    const chrome = chromeArgs(sample.codeInlineChrome, {
      inset: "(x: 2pt, y: 0pt)",
      radius: "2pt",
    });
    rules.push(
      `#show raw.where(block: false): it => box(fill: ${inlineFill}, ${chrome.join(", ")}, it)`,
    );
  }

  const blockColor = fill(sample.codeBlockColor);
  if (blockColor)
    rules.push(`#show raw.where(block: true): set text(fill: ${blockColor})`);
  const blockFill = fill(sample.codeBlockFill);
  if (blockFill) {
    const chrome = chromeArgs(sample.codeChrome, {
      inset: "8pt",
      radius: "4pt",
    });
    rules.push(
      `#show raw.where(block: true): it => block(width: 100%, fill: ${blockFill}, ${chrome.join(", ")}, it)`,
    );
  }

  // `#emph` with a font list whose first family lacks an italic face
  // renders *upright* (Typst degrades style within a family before
  // crossing the list). Route emphasis through an italic-only font list:
  // the Rust book pass expands `__italic__` to families with true
  // italic/oblique faces (body families first), the body names trailing
  // as candidates.
  const emphNames = fontNames(sample.bodyFont);
  // NB: the `[...]` trailing block of a call is *markup* — `it.body`
  // there would render as the literal text "it.body" (the regression);
  // the body needs `#it.body`.
  const emphFill = fillAccent(sample.emFill, sample.textFill);
  rules.push(
    `#show emph: it => text(style: "italic", font: ("__italic__"${emphNames
      .map((name) => `, ${JSON.stringify(name)}`)
      .join("")})${emphFill ? `, fill: ${emphFill}` : ""})[#it.body]`,
  );

  // Accent inks on strong/em (Winter's frost-accent bold). Unstyled
  // elements inherit the body ink — no rule then (a rule would paint
  // `p strong` with the probe's ink, which is not what the viewer does).
  const strongFill = fillAccent(sample.strongFill, sample.textFill);
  if (strongFill) rules.push(`#show strong: set text(fill: ${strongFill})`);

  // Theme heading rules (GitHub themes rule h1/h2): the heading's show
  // appends the rule below its content. Trailing call blocks are markup —
  // every expression needs `#` (the `[it.body]` lesson). A sampled
  // gradient bar (Winter's shimmer underline) wins over the border rule;
  // bars are their static first frame (animation is unrenderable).
  for (let level = 1; level <= 6; level++) {
    const bar = sample.headingBars[level - 1];
    if (bar) {
      rules.push(
        `#show heading.where(level: ${level}): it => [#it#v(0.35em)#line(length: 100%, stroke: ${barStrokeTypst(bar)})]`,
      );
      continue;
    }
    const border = sample.headingBorders[level - 1];
    if (!border) continue;
    const stroke = fill(border.color);
    if (!stroke) continue;
    rules.push(
      `#show heading.where(level: ${level}): it => [#it#v(0.35em)#line(length: 100%, stroke: ${pxToPt(
        border.widthPx,
      ).toFixed(2)}pt + ${stroke})]`,
    );
  }

  const quoteFill = fill(sample.quoteFill);
  if (quoteFill)
    rules.push(`#show quote.where(block: true): set text(fill: ${quoteFill})`);

  // The quote card carries the theme's own padding (blocks.ts emits the
  // wrapping card inset) — zero `#quote`'s built-in 1em side padding, or
  // the card would sit double-padded. It is a show-set on `pad`; the only
  // handle Typst offers on it.
  if (sample.quoteChrome.insetXPx > 0 || sample.quoteChrome.insetYPx > 0) {
    rules.push("#show quote.where(block: true): set pad(x: 0pt)");
  }

  // Custom bullet markers (`ul > li::before` content — snowflakes,
  // blossoms, leaves). The glyph travels as a string literal (contract
  // §1); glyph coverage is per-font-fallback like any text glyph.
  if (sample.bulletMarker) {
    // The marker ink is sampled from `::before` — it is the marker's own
    // color even when it differs from the body ink (that difference is
    // the point), so no body-ink comparison here.
    const markerFill = fill(sample.bulletMarkerFill);
    const marker = textLiteral(sample.bulletMarker);
    rules.push(
      `#set list(marker: ${markerFill ? `text(fill: ${markerFill})[${marker}]` : `[${marker}]`})`,
    );
  }

  const hrStroke = fill(sample.hrStroke);
  // NB: `stroke` is a value constructor, not an element — it cannot appear
  // in a set rule ("only element functions can be used in set rules").
  // Set the stroke on the `line` element instead (the hr emission).
  if (hrStroke) rules.push(`#set line(stroke: ${hrStroke})`);

  return rules.join("\n");
}
