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
  codeInlineColor: string;
  codeInlineFill: string;
  codeBlockColor: string;
  codeBlockFill: string;
  /** Per-token syntax colors sampled from the theme's `.hljs-*` rules. */
  hljsColors: Record<string, string>;
  quoteFill: string;
  hrStroke: string;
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
}

/** Browser-default heading scale (em factors × the 16px body default). */
const DEFAULT_HEADING_PX = [32, 24, 18.72, 16, 13.28, 10.56];

export const DEFAULT_THEME: ThemeSample = {
  pageFill: "#ffffff",
  textFill: "#000000",
  textSizePx: 16,
  linkFill: "#0000ee",
  headingSizesPx: DEFAULT_HEADING_PX,
  headingFills: Array(6).fill("#000000"),
  headingBorders: Array(6).fill(null),
  codeInlineColor: "#000000",
  codeInlineFill: "rgba(0, 0, 0, 0)",
  codeBlockColor: "#000000",
  codeBlockFill: "rgba(0, 0, 0, 0)",
  hljsColors: { ...HLJS_COLORS },
  quoteFill: "#000000",
  hrStroke: "#808080",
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
};

const PROBE_HTML = [
  "<h1></h1>",
  "<h2></h2>",
  "<h3></h3>",
  "<h4></h4>",
  "<h5></h5>",
  "<h6></h6>",
  "<p></p>",
  '<a href="#"></a>',
  "<blockquote><p></p></blockquote>",
  "<table><tr><th></th><td></td></tr></table>",
  "<mark></mark>",
  "<code></code>",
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

    const headingSizesPx: number[] = [];
    const headingFills: string[] = [];
    const headingBorders: ThemeSample["headingBorders"] = [];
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
    }

    // Body/code fonts: the viewer's own stacks, with CSS generics
    // resolved to the concrete faces the browser renders with (the
    // compile-side book pass then guarantees they exist — a generic or
    // missing name falls back to *serif* in Typst).
    const generics = new GenericResolver();
    const fontStack = (selector: string): string => {
      const cs = q(selector);
      const list = cs?.fontFamily ?? "";
      return resolveFontFamily(list, generics) ?? list;
    };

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
      hrStroke: color(q("hr"), "borderTopColor", DEFAULT_THEME.hrStroke),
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
    rules.push(
      `#show heading.where(level: ${level}): set text(size: ${pxToPt(
        sample.headingSizesPx[level - 1],
      ).toFixed(2)}pt${headingFill ? `, fill: ${headingFill}` : ""})`,
    );
  }

  const inlineColor = fill(sample.codeInlineColor);
  if (inlineColor)
    rules.push(`#show raw.where(block: false): set text(fill: ${inlineColor})`);
  const inlineFill = fill(sample.codeInlineFill);
  if (inlineFill) {
    rules.push(
      `#show raw.where(block: false): it => box(fill: ${inlineFill}, inset: (x: 2pt, y: 0pt), radius: 2pt, it)`,
    );
  }

  const blockColor = fill(sample.codeBlockColor);
  if (blockColor)
    rules.push(`#show raw.where(block: true): set text(fill: ${blockColor})`);
  const blockFill = fill(sample.codeBlockFill);
  if (blockFill) {
    rules.push(
      `#show raw.where(block: true): it => block(width: 100%, fill: ${blockFill}, inset: 8pt, radius: 4pt, it)`,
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
  rules.push(
    `#show emph: it => text(style: "italic", font: ("__italic__"${emphNames
      .map((name) => `, ${JSON.stringify(name)}`)
      .join("")}))[#it.body]`,
  );

  // Theme heading rules (GitHub themes rule h1/h2): the heading's show
  // appends the rule below its content. Trailing call blocks are markup —
  // every expression needs `#` (the `[it.body]` lesson).
  for (let level = 1; level <= 6; level++) {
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

  const hrStroke = fill(sample.hrStroke);
  // NB: `stroke` is a value constructor, not an element — it cannot appear
  // in a set rule ("only element functions can be used in set rules").
  // Set the stroke on the `line` element instead (the hr emission).
  if (hrStroke) rules.push(`#set line(stroke: ${hrStroke})`);

  return rules.join("\n");
}
