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
import { findClosing } from "../token-utils";
import { setCellFallback, type TypstBuildContext } from "./context";
import { textLiteral } from "./esc";
import {
  attrFromTag,
  cssColorToTypst,
  imageMarkup,
  isTransparent,
  numericAttrFromTag,
  renderInline,
} from "./inline";
import {
  TYPST_PAGE_CONTENT_WIDTH_PX,
  TYPST_TABLE_CELL_CHROME_PX,
  pxToPt,
} from "./geometry";
import {
  columnWidths,
  measureCell,
  type CellMeasure,
  type TextRun,
  type WidthMetrics,
} from "../table-widths";
import { renderDiagramFence } from "./diagrams";
import { renderCodeBlock } from "./highlight";
import { barStrokeTypst } from "./theme";
import { sourceHighlightLanguage } from "$lib/extensions/fence-options";
import { isSourceOnlyFenceAt } from "../resolve-options";
import {
  renderMathBlock,
  resolveTokenMathOptions,
  type MathRenderOptions,
} from "./math";
import type {
  LayoutCellMeta,
  LayoutOpenMeta,
} from "$lib/extensions/layout/plugin";
import type {
  ResolvedLayoutCell,
  ResolvedLayoutGrid,
} from "$lib/extensions/layout/schema";

interface Block {
  text: string;
  /** Tight-list flow content: attaches to neighbors with `\n`, not `\n\n`. */
  flow: boolean;
}

/**
 * A generated marker glyph that must come from one deterministic family.
 * The Rust font-book pass expands `__symbols__` to the embedded
 * `Viewditor Symbols` subset (which covers the whole app glyph manifest).
 */
function symbolGlyph(glyph: string): string {
  return `#text(font: ("__symbols__"))[${textLiteral(glyph)}]`;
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
): Promise<{ text: string; task: boolean }> {
  const { prefix, tokens: inner } = stripTaskCheckbox(tokens);
  const content = await renderTokens(inner, ctx);
  // The ballot-box glyphs must come from ONE deterministic family: the
  // Rust book pass expands `__symbols__` to the embedded subset covering
  // the whole app glyph manifest.
  return {
    text: prefix ? `${symbolGlyph(prefix)}${content}` : content,
    task: prefix !== "",
  };
}

/** Render one `#list(...)`/`#enum(...)` call from a list body. */
async function renderList(
  body: Token[],
  ordered: boolean,
  start: number,
  ctx: TypstBuildContext,
): Promise<string> {
  const tight = !body.some((t) => t.type === "paragraph_open" && !t.hidden);
  const items: Array<{ text: string; task: boolean }> = [];
  let i = 0;
  while (i < body.length) {
    const token = body[i];
    if (token.type === "list_item_open") {
      const closeIdx = findClosing(body, i, "list_item_close");
      const inner = body.slice(i + 1, closeIdx >= 0 ? closeIdx : body.length);
      items.push(await renderListItemContent(inner, ctx));
      i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
    } else {
      i++;
    }
  }

  const args: string[] = [];
  if (ordered && start !== 1) args.push(`start: ${start}`);
  args.push(`tight: ${tight}`);
  // Item spacing from the theme's `li` margin-bottom (0 = Typst default).
  if (ctx.listSpacingPx > 0) {
    args.push(`spacing: ${pxToPt(ctx.listSpacingPx).toFixed(2)}pt`);
  }
  // The app drops the marker on task items (`list-style: none`): a list
  // that is all tasks shows none at all. Mixed lists keep theirs —
  // Typst markers are per list, not per item. `enum` has no marker
  // parameter; a numbering function returning empty content blanks the
  // numbers the same way.
  const allTask = items.length > 0 && items.every((item) => item.task);
  if (allTask) args.push(ordered ? "numbering: n => []" : "marker: []");
  for (const item of items) {
    args.push(
      item.text.includes("\n")
        ? `[\n${indent(item.text, "    ")}\n  ]`
        : `[${item.text}]`,
    );
  }
  return `${ordered ? "#enum" : "#list"}(\n  ${args.join(",\n  ")},\n)`;
}

/** Math options for a formula: fence `{…}` attrs + directive state. */
function mathOpts(
  ctx: TypstBuildContext,
  sourceLine: number,
  language: string,
): MathRenderOptions {
  return resolveTokenMathOptions(ctx, sourceLine, language);
}

/** Render one `#table(...)` from a table body (rows of `th`/`td` cells). */
async function renderTable(
  body: Token[],
  ctx: TypstBuildContext,
): Promise<string> {
  interface Cell {
    content: string;
    align: "start" | "center" | "end" | null;
    /** Min/max-content widths feeding the column measures. */
    measure: CellMeasure;
  }
  // Column widths come from the shared css-tables-3 model
  // (`../table-widths.ts`); chrome is the `table` default cell inset
  // (`0% + 5pt` per side) plus one stroke width of slack.
  const widthMetrics: WidthMetrics = {
    textPx: ctx.bodyTextSizePx,
    chromePx: TYPST_TABLE_CELL_CHROME_PX + ctx.tableStrokeWidthPx,
  };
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
            measure: measureCell(
              typstCellRuns(next?.children ?? []),
              widthMetrics,
            ),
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
      padded.push({ content: "", align: null, measure: { min: 0, pref: 0 } });
    }
    return padded
      .map((cell) => (cell.content ? `[${cell.content}]` : "[]"))
      .join(`,\n${pad}`);
  };

  // The app renders tables full-width with content-weighted columns
  // (CSS auto layout). Typst 0.15 tables have no `width` parameter, so
  // fractional tracks fill the line and the weights — the css-tables-3
  // used widths per column (`../table-widths.ts`), normalized to the
  // smallest — approximate the auto layout. The min-content floors
  // keep every column at least as wide as its longest unbreakable run.
  const measures = Array.from({ length: colCount }, (_, c) =>
    rows.reduce<CellMeasure>(
      (acc, row) => {
        const m = row.cells[c]?.measure ?? { min: 0, pref: 0 };
        return {
          min: Math.max(acc.min, m.min),
          pref: Math.max(acc.pref, m.pref),
        };
      },
      { min: 0, pref: 0 },
    ),
  );
  const widths = columnWidths(measures, TYPST_PAGE_CONTENT_WIDTH_PX);
  const positives = widths.filter((w) => w > 0);
  const scale = positives.length ? Math.min(...positives) : 1;
  const tracks = widths.map((w) => `${frWeight(w / scale)}fr`).join(", ");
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

/**
 * Break opportunities for the width model: plain text wraps at spaces,
 * while `#raw` spans stay whole — the theme preamble's inline-code rule
 * wraps them in a `box()`, and Typst never hyphenates them. Unknown
 * inline content (math, images) contributes no width; the chrome floor
 * covers it.
 */
function typstCellRuns(children: Token[]): TextRun[] {
  const runs: TextRun[] = [];
  const walk = (tokens: Token[]): void => {
    for (const token of tokens) {
      if (token.type === "text") {
        runs.push({ text: token.content });
      } else if (token.type === "code_inline") {
        runs.push({ text: token.content, mono: true, atomic: true });
      } else if (token.type === "softbreak" || token.type === "hardbreak") {
        runs.push({ text: " " });
      } else if (token.children?.length) {
        walk(token.children);
      }
    }
  };
  walk(children);
  return runs;
}

/** Compact fixed-point for `fr` weights: `1`, `2.26`. */
function frWeight(ratio: number): string {
  const s = ratio.toFixed(2);
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

interface LayoutCellTokens {
  meta?: LayoutCellMeta;
  inner: Token[];
}

/** Pair `layout_cell_open`..`layout_cell_close` ranges with their meta. */
function collectLayoutCells(body: Token[]): LayoutCellTokens[] {
  const cells: LayoutCellTokens[] = [];
  let i = 0;
  while (i < body.length) {
    const token = body[i];
    if (token.type === "layout_cell_open") {
      const closeIdx = findClosing(body, i, "layout_cell_close");
      const end = closeIdx >= 0 ? closeIdx : body.length;
      cells.push({
        meta: token.meta as LayoutCellMeta,
        inner: body.slice(i + 1, end),
      });
      i = end + 1;
    } else {
      i++;
    }
  }
  return cells;
}

/**
 * The width one cell may use, and whether that width is statically known.
 *
 * - Fully numeric grid tracks: the cell's spanned share of the page column
 *   minus the table cell inset (`gap/2` per side, so `gap` total). The
 *   image/frame width then equals the cell's real content box, so baked
 *   alignment and equation-tag margins line up with the content edges.
 * - Natural (`auto`/`cols=auto`) tracks, or any grid containing a natural
 *   track (mixed `1fr, auto, 1fr` grids — the fr share depends on the auto
 *   content): the width is unknowable up front. Return the page width as
 *   the safe upper bound for clamps (plan §7.2) and mark the cell natural
 *   so display math captures at intrinsic width instead of using the
 *   fallback as a concrete layout box.
 *
 * Never return 0: a zero width reaches `renderMathToPng` and crashes the
 * export ("invalid layout width 0").
 */
function layoutCellContent(
  grid: ResolvedLayoutGrid,
  cell: ResolvedLayoutCell,
): { widthPx: number; natural: boolean } {
  const hasNaturalTrack = grid.columns.some((column) => column.weight === null);
  if (grid.mode === "auto" || hasNaturalTrack) {
    return { widthPx: TYPST_PAGE_CONTENT_WIDTH_PX, natural: true };
  }
  const weights = grid.columns.map((column) => column.weight);
  const numeric = weights.filter((w): w is number => typeof w === "number");
  if (numeric.length !== weights.length) {
    return { widthPx: TYPST_PAGE_CONTENT_WIDTH_PX, natural: true };
  }
  const total = numeric.reduce((sum, w) => sum + w, 0);
  if (total <= 0)
    return { widthPx: TYPST_PAGE_CONTENT_WIDTH_PX, natural: true };
  const spanned = weights.slice(
    cell.colIndex,
    cell.colIndex + cell.span,
  ) as number[];
  const spannedSum = spanned.reduce((sum, w) => sum + w, 0);
  if (spannedSum <= 0) {
    return { widthPx: TYPST_PAGE_CONTENT_WIDTH_PX, natural: true };
  }
  const contentW =
    (TYPST_PAGE_CONTENT_WIDTH_PX * spannedSum) / total - grid.gap;
  return { widthPx: Math.max(1, contentW), natural: false };
}

/**
 * One cell's content with the §7.2/§7.5 scoping applied: width clamp for
 * diagrams/math, the align fallback, the content scale (text via `#text`,
 * diagrams/math via their options), restored after the cell.
 */
async function renderLayoutCell(
  cellTokens: LayoutCellTokens,
  cell: ResolvedLayoutCell,
  grid: ResolvedLayoutGrid,
  ctx: TypstBuildContext,
): Promise<string> {
  const previous = {
    width: ctx.cellContentWidthPx,
    natural: ctx.cellNaturalWidth,
    cell: ctx.cell,
  };
  const layout = layoutCellContent(grid, cell);
  ctx.cellContentWidthPx = layout.widthPx;
  ctx.cellNaturalWidth = layout.natural;
  setCellFallback(ctx, {
    align: cell.align,
    scale: cell.scale,
    overflow: cell.overflow,
  });
  try {
    const content = await renderTokens(cellTokens.inner, ctx);
    if (cell.scale === 1) return content;
    // Text scales via the em base (diagrams/math already scaled through
    // their options); headings keep their own show-rule sizes.
    const size = pxToPt(ctx.bodyTextSizePx * cell.scale).toFixed(2);
    return content
      ? `#text(size: ${size}pt)[\n${indent(content, "  ")}\n]`
      : "";
  } finally {
    ctx.cellContentWidthPx = previous.width;
    ctx.cellNaturalWidth = previous.natural;
    setCellFallback(ctx, previous.cell);
  }
}

/**
 * One `#table(...)` layout grid from a `::: … ||| …` container (plan §7.2):
 * track widths from the resolver (fr weights or natural `auto`), gap as
 * gutters, optional theme strokes, per-cell `align` + `colspan`, and every
 * row padded to the full column count.
 */
async function renderLayout(
  openMeta: LayoutOpenMeta | null,
  body: Token[],
  ctx: TypstBuildContext,
): Promise<string> {
  const cellTokens = collectLayoutCells(body);
  const grid = openMeta?.resolvedGrid ?? null;
  if (!grid) {
    // No resolved meta (raw tokens without the layout plugin): degrade to
    // the cells stacked, never a silent hole.
    const parts: string[] = [];
    for (const cell of cellTokens) {
      parts.push(await renderTokens(cell.inner, ctx));
    }
    return parts.filter(Boolean).join("\n\n");
  }

  const trackFor = (
    weight: number | null,
    all: boolean,
    minPos: number,
  ): string =>
    weight === null ? "auto" : all ? "1fr" : `${frWeight(weight / minPos)}fr`;
  const weights = grid.columns.map((column) => column.weight);
  const positives = weights.filter(
    (w): w is number => typeof w === "number" && w > 0,
  );
  const minPositive = positives.length ? Math.min(...positives) : 1;
  const allEqual =
    positives.length > 0 &&
    positives.every((w) => Math.abs(w - positives[0]) < 1e-4);
  const tracks = weights.map((w) => trackFor(w, allEqual, minPositive));
  const args: string[] = [
    `columns: (${tracks.join(", ")}${tracks.length === 1 ? "," : ""})`,
  ];
  // The box model on every surface: the gap is half-gap padding per side,
  // so content spacing matches the viewer's `gap` exactly (§6.2/§7.2) —
  // the same model ODF/OOXML use. Natural `cols=auto` rows without
  // borders use real column/row gutters instead (no outer inset) so the
  // shrink-wrapped row hugs its content and internal spacing is the gap.
  if (grid.mode === "auto" && !grid.hasBorders) {
    args.push(`column-gutter: ${pxToPt(grid.gap).toFixed(2)}pt`);
    args.push(`row-gutter: ${pxToPt(grid.gap).toFixed(2)}pt`);
    args.push("inset: 0.00pt");
  } else {
    args.push(`inset: ${pxToPt(grid.gap / 2).toFixed(2)}pt`);
  }
  // Typst strokes every table cell by default — pin the base explicitly;
  // bordered cells paint their own edges below so shared edges collapse
  // into single lines (the array/table look).
  args.push("stroke: none");
  const strokeValue = (() => {
    const stroke = cssColorToTypst(ctx.tableStroke);
    return stroke && !isTransparent(ctx.tableStroke)
      ? `${pxToPt(ctx.tableStrokeWidthPx).toFixed(2)}pt + ${stroke}`
      : null;
  })();

  // Cells in source order; every row is padded to `colCount` spans so the
  // implicit Typst rows stay rectangular (plan §4.1/§7.2).
  const entries: string[] = [];
  for (let r = 0; r < grid.rows.length; r++) {
    const row = grid.rows[r];
    let spanSum = 0;
    for (const cell of row) {
      const tokens = cellTokens[cell.index] ?? { meta: null, inner: [] };
      const content = await renderLayoutCell(tokens, cell, grid, ctx);
      const h =
        cell.align === "left"
          ? "start"
          : cell.align === "right"
            ? "end"
            : "center";
      const v =
        cell.valign === "top"
          ? "top"
          : cell.valign === "bottom"
            ? "bottom"
            : "horizon";
      const cellArgs = [
        cell.span > 1 ? `colspan: ${cell.span}` : "",
        `align: ${h} + ${v}`,
        // Resolved border: the cell paints its own edges (collapsing with
        // neighbours'); unbordered cells inherit `stroke: none` (holes).
        grid.hasBorders && cell.border && strokeValue
          ? `stroke: ${strokeValue}`
          : "",
      ].filter(Boolean);
      entries.push(
        `table.cell(${cellArgs.join(", ")})[` +
          (content ? `\n${indent(content, "    ")}\n  ` : "") +
          `]`,
      );
      spanSum += cell.span;
    }
    for (let pad = spanSum; pad < grid.colCount; pad++) {
      entries.push(`[]`);
    }
  }
  const table = `#table(\n  ${[...args, ...entries].join(",\n  ")},\n)`;
  if (grid.mode === "auto") {
    const rowAlign =
      grid.align === "center"
        ? "center"
        : grid.align === "right"
          ? "right"
          : "left";
    return `#align(${rowAlign}, block(width: auto, ${table.slice(1)}))`;
  }
  return table;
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
        // A sampled gradient divider (Winter's shimmer bar) carries its
        // own stroke — the static first frame of the animation. Plain
        // rules take the theme color from `#set line` (buildPreamble).
        blocks.push({
          text: ctx.hrBar
            ? `#line(length: 100%, stroke: ${barStrokeTypst(ctx.hrBar)})`
            : "#line(length: 100%)",
          flow: false,
        });
        i++;
        break;

      // ── Blockquote ──
      case "blockquote_open": {
        const closeIdx = findClosing(tokens, i, "blockquote_close");
        if (closeIdx >= 0) {
          const inner = await renderTokens(tokens.slice(i + 1, closeIdx), ctx);
          // The app styles blockquotes as cards (fill, radius, padding —
          // Winter's frosted glass), draws a thick left rule
          // (border-left), or both. Typst's `#quote` only pads. The card
          // chrome and the rule ride on a wrapping block; when the card
          // carries the theme's padding the preamble zeroes the quote's
          // built-in 1em (buildPreamble). Text ink follows the theme's
          // `#show quote` rule.
          const args: string[] = [];
          const cardFill = isTransparent(ctx.quoteCardFill)
            ? null
            : cssColorToTypst(ctx.quoteCardFill);
          if (cardFill) args.push(`fill: ${cardFill}`);
          const sides: string[] = [];
          const bar = isTransparent(ctx.quoteBarFill)
            ? null
            : cssColorToTypst(ctx.quoteBarFill);
          if (bar && ctx.quoteBarWidthPx > 0) {
            sides.push(
              `left: ${pxToPt(ctx.quoteBarWidthPx).toFixed(2)}pt + ${bar}`,
            );
          }
          const chromeStroke =
            ctx.quoteChrome.strokeWidthPx > 0 &&
            !isTransparent(ctx.quoteChrome.stroke)
              ? cssColorToTypst(ctx.quoteChrome.stroke)
              : null;
          if (chromeStroke) {
            const edge = `${pxToPt(ctx.quoteChrome.strokeWidthPx).toFixed(2)}pt + ${chromeStroke}`;
            if (!bar) sides.push(`left: ${edge}`);
            sides.push(`top: ${edge}`, `right: ${edge}`, `bottom: ${edge}`);
          }
          if (sides.length > 0) args.push(`stroke: (${sides.join(", ")})`);
          if (ctx.quoteChrome.radiusPx > 0) {
            args.push(
              `radius: ${pxToPt(ctx.quoteChrome.radiusPx).toFixed(2)}pt`,
            );
          }
          if (ctx.quoteChrome.insetXPx > 0 || ctx.quoteChrome.insetYPx > 0) {
            args.push(
              `inset: (x: ${pxToPt(ctx.quoteChrome.insetXPx).toFixed(2)}pt, y: ${pxToPt(ctx.quoteChrome.insetYPx).toFixed(2)}pt)`,
            );
          }
          blocks.push({
            text: `#block(${args.join(", ")})[\n  #quote(block: true)[\n${indent(inner, "    ")}\n  ]\n]`,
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
          text: (await renderListItemContent(inner, ctx)).text || "",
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
        const sourceOnly = isSourceOnlyFenceAt(
          language,
          sourceLine,
          ctx.directiveMaps,
        );

        // ```math fences stay fence tokens (the katex plugin overrides
        // only the HTML renderer) — route them to math rendering, like the
        // ODT exporter does.
        if (!sourceOnly && fenceLang === "math") {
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
        if (!sourceOnly) {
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
        }

        const codeLanguage = sourceOnly
          ? (sourceHighlightLanguage(language) ?? "")
          : fenceLang;
        blocks.push({
          text: renderCodeBlock(token.content, codeLanguage, ctx),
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

      // ── Layout container (`::: … ||| …` grid, plan §7.2) ──
      case "layout_open": {
        const closeIdx = findClosing(tokens, i, "layout_close");
        const body = tokens.slice(
          i + 1,
          closeIdx >= 0 ? closeIdx : tokens.length,
        );
        blocks.push({
          text: await renderLayout(
            (token.meta as LayoutOpenMeta | null) ?? null,
            body,
            ctx,
          ),
          flow: false,
        });
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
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
          const labelMarkup = label
            ? `${symbolGlyph("▼ ")}${textLiteral(label)}`
            : "";
          const inner = [labelMarkup, body].filter(Boolean).join("\n\n");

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
              blocks.push({
                text: `${symbolGlyph("▼ ")}${textLiteral(label)}`,
                flow: false,
              });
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
