/**
 * Typst preamble codegen — `buildPreamble` turns a sampled theme
 * (`theme-sample.ts`) into Typst `#set`/`#show` rules: the page setup
 * (`paper: "a4", margin: 10mm`, fill = the theme background — full-bleed
 * including the margin ring) plus text/link/heading/code/quote/hr colors.
 * Rules for transparent or untranslatable colors are omitted (a wrong
 * color is worse than the default). Font selection is deliberately not
 * emitted here — bundled-font choice is plan §12.1.
 */
import type { PdfHeaderFooterMode } from "$lib/types";
import { textLiteral } from "./esc";
import { pxToPt } from "./geometry";
import { cssColorToTypst, isTransparent } from "./inline";
import type { BarPaint, BoxChrome, ThemeSample } from "./theme-sample";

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
  // §1) and routes through the embedded symbol subset (`__symbols__`);
  // arbitrary glyphs outside the manifest still get normal system fallback.
  if (sample.bulletMarker) {
    // The marker ink is sampled from `::before` — it is the marker's own
    // color even when it differs from the body ink (that difference is
    // the point), so no body-ink comparison here.
    const markerFill = fill(sample.bulletMarkerFill);
    const marker = textLiteral(sample.bulletMarker);
    const fontArg = `font: ("__symbols__")`;
    const args = markerFill ? `fill: ${markerFill}, ${fontArg}` : fontArg;
    rules.push(`#set list(marker: text(${args})[${marker}])`);
  }

  const hrStroke = fill(sample.hrStroke);
  // NB: `stroke` is a value constructor, not an element — it cannot appear
  // in a set rule ("only element functions can be used in set rules").
  // Set the stroke on the `line` element instead (the hr emission).
  if (hrStroke) rules.push(`#set line(stroke: ${hrStroke})`);

  return rules.join("\n");
}
