/**
 * Inline token → Typst markup.
 *
 * Full mapping: text (as `#"…"` string literals — see `esc.ts`), inline
 * code, emphasis/strong/strike, line breaks, links (target-validated),
 * images (embedded as assets), footnotes (body once, label references
 * after), and the ODT/DOCX inline-HTML parity set (`<br>`, `<sub>`/`<sup>`,
 * `<u>`/`<ins>`, `<del>`/`<s>`/`<strike>`, `<mark>`, `<kbd>`, `<span
 * style>`, `<img>`, inline `<svg>`).
 *
 * Paired styling is a recursive descent: opening tags/tokens collect their
 * inner runs and wrap them (`#emph[…]`, `#sub[…]`, …). Unknown HTML is
 * skipped; un-mapped markdown styling degrades to its inner text.
 */
import type Token from "markdown-it/lib/token.mjs";
import { isTransparentColor } from "$lib/utils/color";
import {
  resolveImage,
  sniffSvgDimensions,
  tryExtractInlineHtmlSvg,
  tryExtractInlineSvg,
  type ResolvedImage,
} from "../images";
import type { InvokeImpl } from "../assets";
import { fitFrameToPage } from "../dimensions";
import type { TypstBuildContext } from "./context";
import { stringLiteral, textLiteral } from "./esc";
import { ERROR_FILL, ERROR_INK } from "./error";
import { TYPST_PAGE_CONTENT_WIDTH_PX, pxToPt } from "./geometry";
import { renderMathInline, resolveMathOptions } from "./math";

/** Concatenated plain text of an inline run (alt text, heading slugs). */
export function plainText(children: Token[]): string {
  let out = "";
  for (const token of children) {
    if (token.type === "text" || token.type === "code_inline") {
      out += token.content;
    } else if (token.children?.length) {
      out += plainText(token.children);
    }
  }
  return out;
}

interface Stop {
  closes: string[];
}

const kbdWrap = (inner: string): string =>
  `#box(stroke: 0.5pt, radius: 2pt, inset: (x: 3pt, y: 1pt), baseline: 2pt)[${inner}]`;

/**
 * `<mark>`/`==…==` — the mark carries its *own* ink: in dark themes the
 * theme text ink is white, which would render white-on-yellow (the
 * "mark text is white" bug). Colors come from the theme probe's `<mark>`.
 */
const markWrap = (inner: string, ctx: TypstBuildContext): string => {
  const fillC = isTransparent(ctx.markFill)
    ? null
    : cssColorToTypst(ctx.markFill);
  const inkC = isTransparent(ctx.markInk) ? null : cssColorToTypst(ctx.markInk);
  const body = inkC ? `#text(fill: ${inkC})[${inner}]` : inner;
  return fillC ? `#highlight(fill: ${fillC})[${body}]` : `#highlight[${body}]`;
};

/** HTML tag pairs mapped to Typst wrappers (matched case-insensitively). */
const HTML_STYLES: Array<{
  opens: string[];
  closes: string[];
  wrap: (inner: string, ctx: TypstBuildContext) => string;
}> = [
  { opens: ["sub"], closes: ["</sub>"], wrap: (x) => `#sub[${x}]` },
  { opens: ["sup"], closes: ["</sup>"], wrap: (x) => `#super[${x}]` },
  {
    opens: ["u", "ins"],
    closes: ["</u>", "</ins>"],
    wrap: (x) => `#underline[${x}]`,
  },
  {
    opens: ["del", "s", "strike"],
    closes: ["</del>", "</s>", "</strike>"],
    wrap: (x) => `#strike[${x}]`,
  },
  { opens: ["mark"], closes: ["</mark>"], wrap: markWrap },
  { opens: ["kbd"], closes: ["</kbd>"], wrap: kbdWrap },
  {
    opens: ["b", "strong"],
    closes: ["</b>", "</strong>"],
    wrap: (x) => `#strong[${x}]`,
  },
  {
    opens: ["i", "em"],
    closes: ["</i>", "</em>"],
    wrap: (x) => `#emph[${x}]`,
  },
];

/** Markdown token pairs mapped to Typst wrappers. */
const TOKEN_STYLES: Array<{
  opens: string[];
  closes: string[];
  wrap: (inner: string, ctx: TypstBuildContext) => string;
}> = [
  { opens: ["em_open"], closes: ["em_close"], wrap: (x) => `#emph[${x}]` },
  { opens: ["mark_open"], closes: ["mark_close"], wrap: markWrap },
  {
    opens: ["strong_open"],
    closes: ["strong_close"],
    wrap: (x) => `#strong[${x}]`,
  },
  { opens: ["s_open"], closes: ["s_close"], wrap: (x) => `#strike[${x}]` },
];

/** Does `lower` open `tag`, with or without attributes? */
function matchesOpen(lower: string, tag: string): boolean {
  return new RegExp(`^<${tag}(\\s[^>]*)?>$`).test(lower);
}

/* ────────────────────────── CSS color → Typst ────────────────────────── */

const NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  silver: "#c0c0c0",
  gray: "#808080",
  grey: "#808080",
  white: "#ffffff",
  maroon: "#800000",
  red: "#ff0000",
  purple: "#800080",
  fuchsia: "#ff00ff",
  magenta: "#ff00ff",
  green: "#008000",
  lime: "#00ff00",
  olive: "#808000",
  yellow: "#ffff00",
  navy: "#000080",
  blue: "#0000ff",
  teal: "#008080",
  aqua: "#00ffff",
  cyan: "#00ffff",
  orange: "#ffa500",
};

/**
 * True for CSS colors that paint nothing (rule omission is then safer).
 * Shared implementation with the page-fill/dark-background checks
 * (`$lib/utils/color`).
 */
export const isTransparent = isTransparentColor;

/** Translate a CSS color to a Typst `rgb(…)` call, or null to ignore it. */
export function cssColorToTypst(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(v))
    return `rgb("${v}")`;
  const rgba =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([0-9.]+)\s*)?\)$/.exec(
      v,
    );
  if (rgba) {
    const [, r, g, b, a] = rgba;
    // Typst's rgb() alpha accepts an integer or a ratio — never a float
    // ("expected integer or ratio, found float").
    return a !== undefined
      ? `rgb(${r}, ${g}, ${b}, ${Math.round(parseFloat(a) * 1000) / 10}%)`
      : `rgb(${r}, ${g}, ${b})`;
  }
  if (v === "transparent") return "rgb(0, 0, 0, 0)";
  return NAMED_COLORS[v] ? `rgb("${NAMED_COLORS[v]}")` : null;
}

/** Wrap `inner` per the recognized properties of `<span style="…">`. */
function spanStyleWrap(raw: string, inner: string): string {
  const styleMatch = raw.match(/style\s*=\s*"([^"]*)"/i);
  if (!styleMatch) return inner;
  const css = styleMatch[1];
  let out = inner;

  const sizeMatch = css.match(/font-size\s*:\s*([\d.]+)(px|pt)/i);
  if (sizeMatch) {
    const size =
      sizeMatch[2].toLowerCase() === "px"
        ? pxToPt(parseFloat(sizeMatch[1]))
        : parseFloat(sizeMatch[1]);
    out = `#text(size: ${size.toFixed(2)}pt)[${out}]`;
  }
  const deco = css.match(/text-decoration\s*:\s*([^;]+)/i);
  if (deco) {
    if (/underline/i.test(deco[1])) out = `#underline[${out}]`;
    if (/line-through/i.test(deco[1])) out = `#strike[${out}]`;
  }
  if (/font-style\s*:\s*italic/i.test(css)) out = `#emph[${out}]`;
  if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(css)) out = `#strong[${out}]`;
  const bgMatch = css.match(/background(?:-color)?\s*:\s*([^;]+)/i);
  if (bgMatch) {
    const color = cssColorToTypst(bgMatch[1]);
    if (color) out = `#highlight(fill: ${color})[${out}]`;
  }
  const colorMatch = css.match(/(?:^|[^-])color\s*:\s*([^;]+)/i);
  if (colorMatch) {
    const color = cssColorToTypst(colorMatch[1]);
    if (color) out = `#text(fill: ${color})[${out}]`;
  }
  return out;
}

/* ───────────────────────────── links ────────────────────────────── */

/**
 * Links need a usable target: Typst's `link` errors at compile time on
 * empty/invalid destinations, and a PDF cannot follow app-relative paths.
 * Internal `#fragment` links become label links when the slug exists; the
 * rest degrade to underlined text with a warning.
 */
function linkMarkup(
  href: string,
  inner: string,
  ctx: TypstBuildContext,
): string {
  const trimmed = href.trim();
  const degrade = (reason: string): string => {
    ctx.warnings.push(`Link target ${JSON.stringify(trimmed)} ${reason}`);
    return `#underline[${inner}]`;
  };
  if (!trimmed) return degrade("is empty");
  if (trimmed.startsWith("#")) {
    const slug = trimmed.slice(1);
    const label = ctx.knownSlugs.get(slug);
    return label
      ? `#link(<${label}>)[${inner}]`
      : degrade("matches no heading");
  }
  if (/^(https?|mailto|ftp|tel):/i.test(trimmed)) {
    return `#link(${stringLiteral(trimmed)})[${inner}]`;
  }
  return degrade("is not an absolute link URL");
}

/* ─────────────────────────── images/svg ─────────────────────────── */

function imageDims(
  entry: ResolvedImage | undefined,
  widthHint: number | undefined,
  heightHint: number | undefined,
): { widthPx: number; heightPx: number } {
  return {
    widthPx: widthHint ?? entry?.widthPx ?? 0,
    heightPx: heightHint ?? entry?.heightPx ?? 0,
  };
}

function imageCall(
  name: string,
  dims: { widthPx: number; heightPx: number },
  altText: string,
  radiusPx = 0,
): string {
  const alt = altText ? `, alt: ${stringLiteral(altText)}` : "";
  let inner: string;
  if (dims.widthPx <= 0 || dims.heightPx <= 0) {
    inner = `image(${stringLiteral(name)}${alt})`;
  } else {
    const frame = fitFrameToPage(
      TYPST_PAGE_CONTENT_WIDTH_PX,
      dims.widthPx,
      dims.heightPx,
    );
    inner = `image(${stringLiteral(name)}, width: ${pxToPt(frame.frameWidthPx).toFixed(2)}pt${alt})`;
  }
  // Bare `image` block-izes in Typst flow — every inline image broke its
  // line (the "linebreaks around the inline SVG" / "squares not on one
  // line" bugs). `#box` keeps it inline at natural size. A themed
  // `img { border-radius }` rounds via the clipping box (Winter's
  // rounded photos).
  return radiusPx > 0
    ? `#box(radius: ${pxToPt(radiusPx).toFixed(2)}pt, clip: true, ${inner})`
    : `#box(${inner})`;
}

/** Unresolvable image → the red error frame (other error boxes' look). */
function missingImageBox(label: string): string {
  return (
    `#box(stroke: 1pt + ${ERROR_INK}, fill: ${ERROR_FILL}, radius: 2pt, inset: 4pt)[` +
    `#text(fill: ${ERROR_INK}, size: 0.9em)[${textLiteral(label)}]]`
  );
}

export async function imageMarkup(
  ctx: TypstBuildContext,
  src: string,
  altText: string,
  widthHint?: number,
  heightHint?: number,
): Promise<string> {
  const invoke: InvokeImpl =
    ctx.invokeImpl ??
    (async () => {
      throw new Error("no IPC available for local image reads");
    });
  const name = await resolveImage(
    src,
    invoke,
    ctx.images,
    ctx.imageCounter,
    ctx.warnings,
    "",
    ctx.filePath ?? null,
  );
  if (name === src || !ctx.images.has(src)) {
    // Resolution failed (warning already recorded) — keep the alt text
    // inside the red error frame.
    return missingImageBox(altText || src);
  }
  return imageCall(
    name,
    imageDims(ctx.images.get(src), widthHint, heightHint),
    altText,
    ctx.imgRadiusPx,
  );
}

async function svgMarkup(
  ctx: TypstBuildContext,
  svgXml: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(svgXml);
  const label = `inline-svg(${ctx.imageCounter.n})`;
  const dims = sniffSvgDimensions(bytes, label, ctx.warnings) ?? {
    width: 0,
    height: 0,
  };
  const name = `image${ctx.imageCounter.n++}.svg`;
  ctx.assets.set(name, bytes);
  return imageCall(name, { widthPx: dims.width, heightPx: dims.height }, "");
}

/* ─────────────────────────── the walk ─────────────────────────── */

export async function renderInline(
  children: Token[],
  ctx: TypstBuildContext,
  sourceLine = 0,
): Promise<string> {
  return (await renderRuns(children, 0, null, ctx, sourceLine)).text;
}

async function renderRuns(
  children: Token[],
  start: number,
  stop: Stop | null,
  ctx: TypstBuildContext,
  sourceLine: number,
): Promise<{ text: string; next: number }> {
  const parts: string[] = [];
  let i = start;

  while (i < children.length) {
    const child = children[i];

    switch (child.type) {
      case "text": {
        // An inline `<svg>` typed into markdown arrives split across text
        // children — collect the whole element when one starts here.
        if (child.content.trimStart().toLowerCase().startsWith("<svg")) {
          const svgRes = tryExtractInlineSvg(children, i);
          if (svgRes) {
            parts.push(await svgMarkup(ctx, svgRes.svgXml));
            i += svgRes.consumedCount;
            continue;
          }
        }
        if (child.content) parts.push(textLiteral(child.content));
        i++;
        break;
      }

      case "code_inline":
        parts.push(`#raw(${stringLiteral(child.content)})`);
        i++;
        break;

      case "softbreak":
        parts.push(" ");
        i++;
        break;

      case "linebreak":
        parts.push("#linebreak()\n");
        i++;
        break;

      case "image": {
        const src = child.attrGet("src") ?? "";
        parts.push(
          await imageMarkup(
            ctx,
            src,
            plainText(child.children ?? []),
            numericAttr(child, "width"),
            numericAttr(child, "height"),
          ),
        );
        i++;
        break;
      }

      case "footnote_ref":
      case "footnote_inline": {
        parts.push(await footnoteMarkup(child, ctx));
        i++;
        break;
      }

      case "math_inline": {
        parts.push(
          await renderMathInline(
            child.content,
            ctx,
            resolveMathOptions(ctx, sourceLine),
          ),
        );
        i++;
        break;
      }

      case "html_inline": {
        const raw = child.content;
        const lower = raw.trim().toLowerCase();

        if (stop && stop.closes.some((c) => lower === c)) {
          return { text: parts.join(""), next: i };
        }
        if (matchesOpen(lower, "br")) {
          parts.push("#linebreak()\n");
          i++;
          break;
        }
        if (lower.startsWith("<svg")) {
          const svgRes = tryExtractInlineHtmlSvg(children, i);
          if (svgRes) {
            parts.push(await svgMarkup(ctx, svgRes.svgXml));
            i += svgRes.consumedCount;
            break;
          }
        }
        if (matchesOpen(lower, "img")) {
          parts.push(
            await imageMarkup(
              ctx,
              attrFromTag(raw, "src") ?? "",
              attrFromTag(raw, "alt") ?? "",
              numericAttrFromTag(raw, "width"),
              numericAttrFromTag(raw, "height"),
            ),
          );
          i++;
          break;
        }
        const style =
          HTML_STYLES.find((s) =>
            s.opens.some((tag) => matchesOpen(lower, tag)),
          ) ??
          (matchesOpen(lower, "span")
            ? { closes: ["</span>"], wrap: (x: string) => x }
            : null);
        if (style) {
          const inner = await renderRuns(
            children,
            i + 1,
            { closes: style.closes },
            ctx,
            sourceLine,
          );
          const body =
            style.closes.length === 1 && style.closes[0] === "</span>"
              ? spanStyleWrap(raw, inner.text)
              : style.wrap(inner.text, ctx);
          parts.push(body);
          i = inner.next + 1;
          break;
        }
        // Unknown HTML (comments, <details>, …): skip the node.
        i++;
        break;
      }

      default: {
        if (stop && stop.closes.includes(child.type)) {
          return { text: parts.join(""), next: i };
        }
        const style = TOKEN_STYLES.find((s) => s.opens.includes(child.type));
        if (style) {
          const inner = await renderRuns(
            children,
            i + 1,
            { closes: style.closes },
            ctx,
            sourceLine,
          );
          parts.push(style.wrap(inner.text, ctx));
          i = inner.next + 1;
          break;
        }
        if (child.type === "link_open") {
          const href = child.attrGet("href") ?? "";
          const inner = await renderRuns(
            children,
            i + 1,
            { closes: ["link_close"] },
            ctx,
            sourceLine,
          );
          parts.push(linkMarkup(href, inner.text, ctx));
          i = inner.next + 1;
          break;
        }
        i++;
        break;
      }
    }
  }

  return { text: parts.join(""), next: i };
}

/* ──────────────────────────── footnotes ──────────────────────────── */

async function footnoteMarkup(
  token: Token,
  ctx: TypstBuildContext,
): Promise<string> {
  if (token.type === "footnote_inline") {
    const body = await renderInline(token.children ?? [], ctx);
    return `#footnote[${body}]`;
  }
  const id = String(token.meta?.id ?? token.meta?.label ?? "0");
  const label = ctx.footnoteLabels.get(id);
  if (!label) {
    ctx.warnings.push(`Footnote ${id} has no pre-rendered body`);
    return "";
  }
  if (ctx.usedFootnotes.has(id)) {
    return `#footnote(<${label}>)`;
  }
  ctx.usedFootnotes.add(id);
  return `#footnote[${ctx.footnoteBodies.get(id) ?? ""}] <${label}>`;
}

/* ─────────────────────────── attr helpers ────────────────────────── */

function numericAttr(token: Token, name: string): number | undefined {
  const raw = token.attrGet(name);
  const n = raw ? parseFloat(raw) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

export function attrFromTag(raw: string, name: string): string | undefined {
  const match = raw.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, "i"));
  return match ? match[1] : undefined;
}

export function numericAttrFromTag(
  raw: string,
  name: string,
): number | undefined {
  const value = attrFromTag(raw, name);
  const n = value ? parseFloat(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
}
