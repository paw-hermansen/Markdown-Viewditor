/**
 * Block token → Typst markup.
 *
 * Minimal mapping in this commit: headings, paragraphs, horizontal rules,
 * blockquotes, nested bullet/ordered/task lists, and code fences. Tables,
 * math/diagram fences, and inline styling land in later commits; anything
 * not yet mapped degrades to its inner content (or is skipped for pure
 * structural markers) rather than breaking compilation.
 *
 * Block joining is flow-aware: `markdown-it` marks tight-list paragraphs
 * with `hidden: true`, and those must attach to their neighbors with a
 * single newline (no parbreak) or tight lists come out loosely spaced.
 */
import type Token from "markdown-it/lib/token.mjs";
import { findClosing } from "../token-walker";
import type { TypstBuildContext } from "./context";
import { textLiteral } from "./esc";
import {
  attrFromTag,
  cssColorToTypst,
  imageMarkup,
  isTransparent,
  numericAttrFromTag,
  plainText,
  renderInline,
} from "./inline";
import { pxToPt } from "./geometry";
import { KATEX_OPTIONS_SCHEMA } from "$lib/extensions/katex";
import { fenceAttrs, renderDiagramFence } from "./diagrams";
import { renderCodeBlock } from "./highlight";
import {
  renderMathBlock,
  resolveMathOptions,
  type MathRenderOptions,
} from "./math";

interface Block {
  text: string;
  /** Tight-list flow content: attaches to neighbors with `\n`, not `\n\n`. */
  flow: boolean;
}

function joinBlocks(blocks: Block[]): string {
  let out = "";
  let prevFlow = false;
  for (const block of blocks) {
    if (!block.text) continue;
    if (out) out += block.flow || prevFlow ? "\n" : "\n\n";
    out += block.text;
    prevFlow = block.flow;
  }
  return out;
}

/** The details card chrome: summary + body in one bordered block. */
function detailsCard(inner: string, ctx: TypstBuildContext): string {
  const stroke = isTransparent(ctx.cardStyle.stroke)
    ? null
    : cssColorToTypst(ctx.cardStyle.stroke);
  const fill = isTransparent(ctx.cardStyle.fill)
    ? null
    : cssColorToTypst(ctx.cardStyle.fill);
  const args = [
    stroke ? `stroke: 0.5pt + ${stroke}` : "",
    fill ? `fill: ${fill}` : "",
    "radius: 4pt",
    "inset: 8pt",
  ].filter(Boolean);
  return `#block(${args.join(", ")})[\n${indent(inner, "  ")}\n]`;
}

/** Indent every non-empty line (cosmetic — inside `[...]`/brackets). */
function indent(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((line) => (line ? prefix + line : line))
    .join("\n");
}

/**
 * The task-list checkbox `markdown-it-task-lists` injects as inline HTML at
 * the start of the item's first inline run. Returns the glyph prefix (the
 * same `☐`/`☑` the ODT exporter uses) and the tokens with the checkbox
 * removed (so the later inline-HTML mapping can never resurrect it).
 *
 * Scope is one list item only: the walk stops at the item's own first
 * inline and at any nested list. Scanning deeper *stole* nested items'
 * checkboxes — parent rows showed `☐`/`☑` they never had while the real
 * task rows lost theirs.
 */
function stripTaskCheckbox(tokens: Token[]): {
  prefix: string;
  tokens: Token[];
} {
  for (const token of tokens) {
    // A nested list starts here — its items' checkboxes are their own
    // (deeper scanning stole them: parent rows showed `☐`/`☑` they never
    // had while the real task rows lost theirs).
    if (
      token.type === "bullet_list_open" ||
      token.type === "ordered_list_open"
    ) {
      break;
    }
    if (token.type === "inline") {
      // The checkbox can only sit at the item's own first inline.
      return { prefix: stripOwnCheckbox(token), tokens };
    }
  }
  return { prefix: "", tokens };
}

/** Strip the checkbox `html_inline` from one inline token; "" = none. */
function stripOwnCheckbox(token: Token): string {
  const children = token.children;
  const first = children?.[0];
  if (
    children &&
    first?.type === "html_inline" &&
    first.content.includes("task-list-item-checkbox")
  ) {
    const prefix = first.content.includes("checked") ? "\u2611 " : "\u2610 ";
    // The plugin leaves `[ ]`'s trailing space on the next text token;
    // consume one leading space so the glyph prefix doesn't double it.
    // (Tokens are the export's own parse — mutations stay local to it.)
    const rest = children.slice(1);
    const next = rest[0];
    if (next?.type === "text" && next.content.startsWith(" ")) {
      next.content = next.content.slice(1);
      if (!next.content) rest.shift();
    }
    token.children = rest;
    return prefix;
  }
  return "";
}

async function renderListItemContent(
  tokens: Token[],
  ctx: TypstBuildContext,
): Promise<string> {
  const { prefix, tokens: inner } = stripTaskCheckbox(tokens);
  const content = await renderTokens(inner, ctx);
  // The ballot-box glyphs must come from ONE family: font fallback picks
  // per glyph, and ☑ arrived from a much larger font than ☐. The Rust
  // book pass expands `__checkmarks__` to a family covering both.
  return prefix
    ? `#text(font: ("__checkmarks__"))[${textLiteral(prefix)}]${content}`
    : content;
}

/** Render one `#list(...)`/`#enum(...)` call from a list body. */
async function renderList(
  body: Token[],
  ordered: boolean,
  start: number,
  ctx: TypstBuildContext,
): Promise<string> {
  const tight = !body.some((t) => t.type === "paragraph_open" && !t.hidden);
  const items: string[] = [];
  let i = 0;
  while (i < body.length) {
    const token = body[i];
    if (token.type === "list_item_open") {
      const closeIdx = findClosing(body, i, "list_item_close");
      const inner = body.slice(i + 1, closeIdx >= 0 ? closeIdx : body.length);
      items.push((await renderListItemContent(inner, ctx)) || "");
      i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
    } else {
      i++;
    }
  }

  const args: string[] = [];
  if (ordered && start !== 1) args.push(`start: ${start}`);
  args.push(`tight: ${tight}`);
  for (const item of items) {
    args.push(
      item.includes("\n") ? `[\n${indent(item, "    ")}\n  ]` : `[${item}]`,
    );
  }
  return `${ordered ? "#enum" : "#list"}(\n  ${args.join(",\n  ")},\n)`;
}

/** Render one `#table(...)` from a table body (rows of `th`/`td` cells). */
/** Math options for a formula: fence `{…}` attrs + directive state. */
function mathOpts(
  ctx: TypstBuildContext,
  sourceLine: number,
  language: string,
): MathRenderOptions {
  return resolveMathOptions(
    ctx,
    sourceLine,
    language ? fenceAttrs(language, KATEX_OPTIONS_SCHEMA) : {},
  );
}

async function renderTable(
  body: Token[],
  ctx: TypstBuildContext,
): Promise<string> {
  interface Cell {
    content: string;
    align: "start" | "center" | "end" | null;
    /** Plain-text length — weights the fractional column tracks. */
    weight: number;
  }
  const rows: Array<{ header: boolean; cells: Cell[] }> = [];
  let inHeader = false;

  for (let i = 0; i < body.length; i++) {
    const token = body[i];
    switch (token.type) {
      case "thead_open":
        inHeader = true;
        break;
      case "thead_close":
        inHeader = false;
        break;
      case "tr_open": {
        const closeIdx = findClosing(body, i, "tr_close");
        const row: Cell[] = [];
        for (let j = i + 1; j < (closeIdx >= 0 ? closeIdx : body.length); j++) {
          const cell = body[j];
          if (cell.type !== "th_open" && cell.type !== "td_open") continue;
          const next = body[j + 1];
          const content =
            next?.type === "inline" && next.children
              ? await renderInline(next.children, ctx, next.map?.[0] ?? 0)
              : "";
          row.push({
            content,
            align: cellAlign(cell),
            weight: plainText(next?.children ?? []).length,
          });
        }
        if (row.length > 0) rows.push({ header: inHeader, cells: row });
        i = closeIdx >= 0 ? closeIdx : body.length;
        break;
      }
      default:
        break;
    }
  }

  const colCount = rows.reduce((n, row) => Math.max(n, row.cells.length), 1);
  // Markdown aligns whole columns (the delimiter row decides for every
  // row), so one `align` array drives the Typst table.
  const aligns: Array<"start" | "center" | "end" | null> =
    rows.find((row) => row.header)?.cells.map((cell) => cell.align) ?? [];
  const alignSpec = Array.from(
    { length: colCount },
    (_, c) => aligns[c] ?? null,
  );
  const hasAlign = alignSpec.some((a) => a !== null);

  const cellRow = (cells: Cell[], pad: string): string => {
    const padded = [...cells];
    while (padded.length < colCount) {
      padded.push({ content: "", align: null, weight: 0 });
    }
    return padded
      .map((cell) => (cell.content ? `[${cell.content}]` : "[]"))
      .join(`,\n${pad}`);
  };

  // The app renders tables full-width with content-weighted columns
  // (CSS auto layout). Typst 0.15 tables have no `width` parameter, so
  // fractional tracks fill the line and the weights (plain-text length
  // per column + a padding allowance) approximate the auto layout.
  const weights = Array.from({ length: colCount }, (_, c) =>
    Math.max(
      1,
      rows.reduce((n, row) => Math.max(n, row.cells[c]?.weight ?? 0), 0) + 4,
    ),
  );
  const tracks = weights.map((w) => `${w}fr`).join(", ");
  const args: string[] = [`columns: (${tracks}${colCount === 1 ? "," : ""})`];
  const stroke = cssColorToTypst(ctx.tableStroke);
  if (stroke && !isTransparent(ctx.tableStroke)) {
    const width = pxToPt(ctx.tableStrokeWidthPx).toFixed(2);
    args.push(`stroke: ${width}pt + ${stroke}`);
  }
  const headerFill = isTransparent(ctx.tableHeaderFill)
    ? null
    : cssColorToTypst(ctx.tableHeaderFill);
  if (headerFill) {
    args.push(`fill: (x, y) => if y == 0 { ${headerFill} }`);
  }
  if (hasAlign) {
    const list = alignSpec.map((a) => a ?? "start").join(", ");
    args.push(colCount === 1 ? `align: ${list}` : `align: (${list})`);
  }
  for (const row of rows) {
    if (row.header) {
      args.push(`table.header(\n    ${cellRow(row.cells, "    ")},\n  )`);
    } else {
      args.push(cellRow(row.cells, "  "));
    }
  }
  return `#table(\n  ${args.join(",\n  ")},\n)`;
}

/** Per-cell alignment from markdown-it's `style="text-align: …"` attr. */
function cellAlign(token: Token): "start" | "center" | "end" | null {
  const style = token.attrGet("style") ?? "";
  const match = /text-align:\s*(left|center|right)/i.exec(style);
  if (!match) return null;
  return match[1].toLowerCase() === "center"
    ? "center"
    : match[1].toLowerCase() === "right"
      ? "end"
      : "start";
}

export async function renderTokens(
  tokens: Token[],
  ctx: TypstBuildContext,
): Promise<string> {
  const blocks: Block[] = [];
  // Split-shape `<details>` (open/close in separate html blocks): block
  // index where the open card's content starts.
  const detailsStack: number[] = [];
  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i];

    switch (token.type) {
      // ── Headings ──
      case "heading_open": {
        const level = Math.min(
          6,
          Math.max(1, parseInt(token.tag.replace("h", ""), 10) || 1),
        );
        const next = tokens[i + 1];
        const content =
          next?.type === "inline" && next.children
            ? await renderInline(next.children, ctx, next.map?.[0] ?? 0)
            : "";
        const closeIdx = findClosing(tokens, i, "heading_close");
        const label = ctx.headingLabels.get(token);
        const labelled = label ? `${content} <${label}>` : content;
        blocks.push({
          text: `${"=".repeat(level)} ${labelled}`.trimEnd(),
          flow: false,
        });
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      // ── Paragraph (hidden = tight-list flow) ──
      case "paragraph_open": {
        const next = tokens[i + 1];
        const content =
          next?.type === "inline" && next.children
            ? await renderInline(next.children, ctx, next.map?.[0] ?? 0)
            : "";
        const closeIdx = findClosing(tokens, i, "paragraph_close");
        blocks.push({ text: content, flow: token.hidden === true });
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      // ── Horizontal rule ──
      case "hr":
        blocks.push({ text: "#line(length: 100%)", flow: false });
        i++;
        break;

      // ── Blockquote ──
      case "blockquote_open": {
        const closeIdx = findClosing(tokens, i, "blockquote_close");
        if (closeIdx >= 0) {
          const inner = await renderTokens(tokens.slice(i + 1, closeIdx), ctx);
          // The app draws a thick left rule (border-left); Typst's `#quote`
          // only pads. The rule rides on a wrapping block; the quote's own
          // 1em padding separates the text from it. Text ink follows the
          // theme's `#show quote` rule (buildPreamble).
          const bar = isTransparent(ctx.quoteBarFill)
            ? null
            : cssColorToTypst(ctx.quoteBarFill);
          const stroke = bar
            ? `stroke: (left: ${pxToPt(ctx.quoteBarWidthPx).toFixed(2)}pt + ${bar}), `
            : "";
          blocks.push({
            text: `#block(${stroke})[\n  #quote(block: true)[\n${indent(inner, "    ")}\n  ]\n]`,
            flow: false,
          });
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      // ── Lists ──
      case "bullet_list_open": {
        const closeIdx = findClosing(tokens, i, "bullet_list_close");
        if (closeIdx >= 0) {
          blocks.push({
            text: await renderList(
              tokens.slice(i + 1, closeIdx),
              false,
              1,
              ctx,
            ),
            flow: false,
          });
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      case "ordered_list_open": {
        const closeIdx = findClosing(tokens, i, "ordered_list_close");
        if (closeIdx >= 0) {
          const start = parseInt(token.attrGet("start") ?? "1", 10) || 1;
          blocks.push({
            text: await renderList(
              tokens.slice(i + 1, closeIdx),
              true,
              start,
              ctx,
            ),
            flow: false,
          });
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      // ── List item outside a handled list (defensive fallback) ──
      case "list_item_open": {
        const closeIdx = findClosing(tokens, i, "list_item_close");
        const inner = tokens.slice(
          i + 1,
          closeIdx >= 0 ? closeIdx : tokens.length,
        );
        blocks.push({
          text: (await renderListItemContent(inner, ctx)) || "",
          flow: true,
        });
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      // ── Math (rendered to PNG — see typst/math.ts) ──
      case "math_block": {
        blocks.push({
          text: await renderMathBlock(
            token.content,
            ctx,
            mathOpts(ctx, token.map?.[0] ?? 0, ""),
          ),
          flow: false,
        });
        i++;
        break;
      }

      // ── Code / math / diagram fences ──
      case "fence": {
        const language = token.info.trim();
        const fenceLang = language.split(/\s+/)[0].toLowerCase();
        const sourceLine = token.map?.[0] ?? 0;

        // ```math fences stay fence tokens (the katex plugin overrides
        // only the HTML renderer) — route them to math rendering, like the
        // ODT exporter does.
        if (fenceLang === "math") {
          blocks.push({
            text: await renderMathBlock(
              token.content,
              ctx,
              mathOpts(ctx, sourceLine, language),
            ),
            flow: false,
          });
          i++;
          break;
        }

        // Diagram languages render to SVG (PNG via the fallback valve);
        // on render failure the hook warns and returns null — the fence's
        // source is exported as code below (the ODT contract).
        const diagram = await renderDiagramFence(
          language,
          token.content,
          sourceLine,
          ctx,
        );
        if (diagram) {
          blocks.push({ text: diagram, flow: false });
          i++;
          break;
        }

        blocks.push({
          text: renderCodeBlock(token.content, fenceLang, ctx),
          flow: false,
        });
        i++;
        break;
      }

      case "code_block": {
        blocks.push({
          text: renderCodeBlock(token.content, "", ctx),
          flow: false,
        });
        i++;
        break;
      }

      // ── Table ──
      case "table_open": {
        const closeIdx = findClosing(tokens, i, "table_close");
        if (closeIdx >= 0) {
          blocks.push({
            text: await renderTable(tokens.slice(i + 1, closeIdx), ctx),
            flow: false,
          });
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      // ── Footnote bodies are pre-rendered (generate.ts) ──
      case "footnote_block_open": {
        const closeIdx = findClosing(tokens, i, "footnote_block_close");
        i = closeIdx >= 0 ? closeIdx + 1 : tokens.length;
        break;
      }

      // ── Block HTML: the inline-HTML parity set as flow content ──
      case "html_block": {
        const html = token.content;
        const opensDetails = /<details\b/i.test(html);
        const closesDetails = /<\/details>/i.test(html);

        if (opensDetails || closesDetails) {
          // Details render "open" as a card — ▼ label + body in one
          // bordered block (the frontmatter card's chrome). PDF has no
          // expand/collapse widget, so the summary must read as attached
          // to its content; the ▼ matches the open state (the viewer's
          // ▶ is its closed state).
          const summary = /<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(html);
          const label = summary
            ? summary[1].replace(/<[^>]+>/g, "").trim()
            : "";
          // The body is full markdown when a re-parser supplied the tokens
          // (headings keep labels so in-body anchors resolve), plain text
          // otherwise.
          const bodyTokens = ctx.detailsBodies.get(token);
          const rawBody =
            /<\/summary>([\s\S]*?)<\/details>/i.exec(html)?.[1] ?? "";
          const rawText = rawBody.replace(/<[^>]+>/g, "").trim();
          const body = bodyTokens
            ? await renderTokens(bodyTokens, ctx)
            : rawText
              ? textLiteral(rawText)
              : "";
          const inner = [label ? textLiteral(`▼ ${label}`) : "", body]
            .filter(Boolean)
            .join("\n\n");

          if (opensDetails && closesDetails) {
            // Whole `<details>…</details>` in one html block.
            if (inner) {
              blocks.push({ text: detailsCard(inner, ctx), flow: false });
            }
          } else if (opensDetails) {
            // Split shape: open the card at the summary and wrap every
            // block until the matching `</details>`.
            const start = blocks.length;
            if (label) {
              blocks.push({ text: textLiteral(`▼ ${label}`), flow: false });
            }
            if (body) blocks.push({ text: body, flow: false });
            detailsStack.push(start);
          } else {
            const start = detailsStack.pop();
            if (start !== undefined && start < blocks.length) {
              const wrapped = joinBlocks(blocks.splice(start));
              blocks.push({ text: detailsCard(wrapped, ctx), flow: false });
            }
          }
          i++;
          break;
        }

        // `<img>` tags render as images; everything else (comments, bare
        // tags) is skipped.
        for (const m of html.matchAll(/<img\s[^>]*>/gi)) {
          blocks.push({
            text: await imageMarkup(
              ctx,
              attrFromTag(m[0], "src") ?? "",
              attrFromTag(m[0], "alt") ?? "",
              numericAttrFromTag(m[0], "width"),
              numericAttrFromTag(m[0], "height"),
            ),
            flow: false,
          });
        }
        i++;
        break;
      }

      default:
        i++;
        break;
    }
  }

  return joinBlocks(blocks);
}
