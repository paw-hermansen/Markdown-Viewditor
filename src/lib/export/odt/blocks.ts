import type Token from "markdown-it/lib/token.mjs";
import { escapeXml } from "$lib/utils/escape";
import { S, listStyleName, type ListKind } from "./odf-styles";
import { findClosing } from "../token-utils";
import {
  checkboxPrefixOf,
  countTableColumns,
  detectTaskList,
  parseTextAlign,
  stripCheckbox,
} from "../token-analysis";
import { escWithSpaces } from "./utils";
import {
  HLJS_COLORS,
  highlightToLines,
  renderHighlightedLine,
} from "./highlight";
import { getPrettyMode } from "$lib/highlight/pretty/mode";
import {
  computeMermaidFrameDims,
  computeVegaLiteFrameDims,
  fitFrameToPage,
  ODT_PAGE_CONTENT_WIDTH_PX,
} from "./dimensions";
import { KATEX_OPTIONS_SCHEMA } from "$lib/extensions/katex/renderer";
import { MERMAID_OPTIONS_SCHEMA } from "$lib/extensions/mermaid/schema";
import { renderMermaidSvgForExport } from "$lib/extensions/mermaid/renderer";
import { SMILES_OPTIONS_SCHEMA } from "$lib/extensions/smiles/schema";
import {
  ensureSmilesLoaded,
  renderSmilesSvg,
} from "$lib/extensions/smiles/renderer";
import { VEGA_LITE_OPTIONS_SCHEMA } from "$lib/extensions/vega-lite/schema";
import {
  ensureVegaLoaded,
  renderVegaLiteSvgForExport,
} from "$lib/extensions/vega-lite/renderer";
import { inlineSvgImageHrefs } from "../svg-images";
import { cssLengthToInches, resolveImage, sniffSvgDimensions } from "./images";
import {
  fenceAttrs,
  prepareDiagramFence,
  renderDiagramFence,
  roundedFrame,
  type DiagramPrepared,
} from "../diagram-fence";
import { measureCodeBlockWidth, measureLayoutCell } from "../layout-measure";
import {
  isSourceOnlyFenceAt,
  type MermaidExportOptions,
} from "../resolve-options";
import type { SmilesRenderOptions } from "$lib/extensions/smiles/renderer";
import type { VegaLiteRenderOptions } from "$lib/extensions/vega-lite/schema";
import { sourceHighlightLanguage } from "$lib/extensions/fence-options";
import type { OdtBuildContext } from "./context";
import {
  renderMathObject,
  buildMermaidOptions,
  buildMathRenderOpts,
  buildSmilesOptions,
  buildVegaLiteOptions,
  ensureAutoStyle,
  measureMathObjectWidth,
  tryRasterizeSvg,
  addSvgImage,
} from "./media";
import {
  layoutColumnWidthsPx,
  measureCell,
  textRunsFromTokens,
  type CellMeasure,
  type WidthMetrics,
} from "../table-widths";
import type { LayoutOpenMeta } from "$lib/extensions/layout/plugin";
import type {
  ResolvedLayoutCell,
  ResolvedLayoutGrid,
} from "$lib/extensions/layout/schema";
import { renderInline } from "./inline";

/**
 * Paragraph style with the layout-cell overrides applied (plan §7.3/§7.5):
 * the cell's align (below fence attrs/directive state) and its content
 * scale (percentage font size against the parent style). One deduped
 * automatic style per (base, align, scale); outside layout cells this is
 * the base style unchanged.
 */
export function layoutParagraphStyle(
  ctx: OdtBuildContext,
  base: string,
): string {
  const scale = ctx.cell?.scale ?? 1;
  const align =
    ctx.cell?.align && ctx.cell.align !== "left" ? ctx.cell.align : null;
  if (scale === 1 && !align) return base;
  const suffix =
    (align ? `_${align === "center" ? "Center" : "Right"}` : "") +
    (scale !== 1 ? `_S${Math.round(scale * 100)}` : "");
  const name = `${base}${suffix}`;
  const props =
    (align ? `<style:paragraph-properties fo:text-align="${align}"/>` : "") +
    (scale !== 1
      ? `<style:text-properties fo:font-size="${Math.round(scale * 100)}%"/>`
      : "");
  ensureAutoStyle(
    ctx,
    name,
    `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${base}">${props}</style:style>`,
  );
  return name;
}

export function paragraphStyle(ctx: OdtBuildContext): string {
  let quoteDepth = 0;
  for (let j = 0; j < ctx.contextStack.length; j++) {
    if (ctx.contextStack[j] === "blockquote") quoteDepth++;
  }
  return layoutParagraphStyle(
    ctx,
    quoteDepth > 0 ? S.quote(Math.min(quoteDepth, 9)) : S.body,
  );
}

export function listItemParagraphStyle(ctx: OdtBuildContext): string {
  let quoteDepth = 0;
  for (let j = 0; j < ctx.contextStack.length; j++) {
    if (ctx.contextStack[j] === "blockquote") quoteDepth++;
  }
  return layoutParagraphStyle(
    ctx,
    quoteDepth > 0 ? `QuoteList_20_${Math.min(quoteDepth, 9)}` : "Standard",
  );
}

export async function renderListItemContent(
  ctx: OdtBuildContext,
  liInner: Token[],
): Promise<string> {
  // The task-list glyph prefix for this item; the checkbox HTML itself is
  // stripped from the inline children as they render (token-analysis.ts).
  const checkboxPrefix = checkboxPrefixOf(liInner);

  let result = "";
  let i = 0;
  let firstParagraph = true;
  while (i < liInner.length) {
    const t = liInner[i];
    if (t.type === "bullet_list_open" || t.type === "ordered_list_open") {
      const closeIdx = findClosing(
        liInner,
        i,
        t.type.replace("_open", "_close"),
      );
      if (closeIdx >= 0) {
        const nestedKind: ListKind =
          t.type === "bullet_list_open" ? "bullet" : "number";
        result += await renderList(
          ctx,
          liInner.slice(i + 1, closeIdx),
          nestedKind,
        );
        i = closeIdx + 1;
        continue;
      }
    }
    // Render inline/paragraph content
    if (t.type === "paragraph_open") {
      const next = liInner[i + 1];
      let content = "";
      if (next?.type === "inline" && next.children) {
        content = await renderInline(
          ctx,
          stripCheckbox(next.children),
          next.map?.[0] ?? 0,
        );
      }
      if (firstParagraph && checkboxPrefix) {
        content = escapeXml(checkboxPrefix) + content;
        firstParagraph = false;
      }
      const closeIdx = findClosing(liInner, i, "paragraph_close");
      result += `<text:p text:style-name="${listItemParagraphStyle(ctx)}">${content}</text:p>\n`;
      i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
      continue;
    }
    // Standalone inline (tight lists skip paragraph_open)
    if (t.type === "inline" && t.children) {
      let content = await renderInline(
        ctx,
        stripCheckbox(t.children),
        t.map?.[0] ?? 0,
      );
      if (firstParagraph && checkboxPrefix) {
        content = escapeXml(checkboxPrefix) + content;
        firstParagraph = false;
      }
      result += `<text:p text:style-name="${listItemParagraphStyle(ctx)}">${content}</text:p>\n`;
      i++;
      continue;
    }
    // Nested code blocks inside a list item render through the normal
    // fence/code-block paths (lists may hold fenced code).
    if (t.type === "fence" || t.type === "code_block") {
      result += `${await renderTokens(ctx, [t])}\n`;
      i++;
      continue;
    }
    i++;
  }
  return result;
}

export async function renderList(
  ctx: OdtBuildContext,
  innerTokens: Token[],
  kindHint: ListKind,
): Promise<string> {
  const kind: ListKind =
    kindHint === "bullet" && detectTaskList(innerTokens) ? "task" : kindHint;
  ctx.contextStack.push(
    kind === "task"
      ? "task_list"
      : kind === "bullet"
        ? "bullet_list"
        : "ordered_list",
  );
  const sn = listStyleName(kind);

  const itemParts: string[] = [];
  let j = 0;
  while (j < innerTokens.length) {
    if (innerTokens[j].type === "list_item_open") {
      const liClose = findClosing(innerTokens, j, "list_item_close");
      if (liClose >= 0) {
        const liInner = innerTokens.slice(j + 1, liClose);
        const contentXml = await renderListItemContent(ctx, liInner);
        itemParts.push(
          `        <text:list-item>\n${contentXml}        </text:list-item>`,
        );
        j = liClose + 1;
        continue;
      }
    }
    j++;
  }

  ctx.contextStack.pop();
  return `      <text:list text:style-name="${sn}">\n${itemParts.join("\n")}\n      </text:list>`;
}

/* ─────────────────────── layout containers (:::/|||) ──────────────────── */

interface LayoutCellRange {
  inner: Token[];
}

/** Pair `layout_cell_open`..`layout_cell_close` ranges with their content. */
function collectLayoutCellRanges(body: Token[]): LayoutCellRange[] {
  const cells: LayoutCellRange[] = [];
  let i = 0;
  while (i < body.length) {
    const token = body[i];
    if (token.type === "layout_cell_open") {
      const closeIdx = findClosing(body, i, "layout_cell_close");
      const end = closeIdx >= 0 ? closeIdx : body.length;
      cells.push({ inner: body.slice(i + 1, end) });
      i = end + 1;
    } else {
      i++;
    }
  }
  return cells;
}

/**
 * Natural page-space width of one block token in a layout cell. Only
 * diagram, math and code fences need special handling; text is covered by
 * `measureLayoutCell`.
 */
async function measureOdtCellBlockWidth(
  ctx: OdtBuildContext,
  token: Token,
): Promise<number | null> {
  if (token.type === "image") {
    const src = token.attrGet("src") ?? "";
    const widthAttr = token.attrGet("width");
    const widthIn = widthAttr ? cssLengthToInches(widthAttr) : null;
    if (widthIn !== null) return widthIn * 96;
    const resolved = await resolveImage(
      src,
      ctx.invokeImpl,
      ctx.images,
      ctx.imageCounter,
      ctx.warnings,
      "Pictures/",
      ctx.filePath ?? null,
    );
    if (resolved !== src) {
      const img = ctx.images.get(src);
      if (img && img.widthPx > 0) return img.widthPx;
    }
    return null;
  }
  if (token.type === "math_block" || token.type === "math_inline") {
    return measureMathObjectWidth(
      ctx,
      token.content,
      buildMathRenderOpts(ctx, token.map?.[0] ?? 0),
      token.type === "math_block" ? "block" : "inline",
    );
  }
  if (token.type !== "fence") return null;
  const language = token.info.trim();
  const fenceLang = language.split(/\s+/)[0].toLowerCase();
  const sourceLine = token.map?.[0] ?? 0;
  const sourceOnly = isSourceOnlyFenceAt(
    language,
    sourceLine,
    ctx.directiveMaps,
  );

  if (!sourceOnly && fenceLang === "math") {
    const fenceOpts = fenceAttrs(language, KATEX_OPTIONS_SCHEMA);
    return measureMathObjectWidth(
      ctx,
      token.content,
      buildMathRenderOpts(ctx, sourceLine, fenceOpts),
    );
  }

  if (!sourceOnly && fenceLang === "mermaid") {
    const prepared =
      (ctx.diagramCache.get(token) as
        DiagramPrepared<MermaidExportOptions> | undefined) ??
      (await prepareDiagramFence({
        content: token.content,
        fenceInfo: language,
        schema: MERMAID_OPTIONS_SCHEMA,
        sourceLine,
        hooks: {
          resolveOptions: (line, opts) => buildMermaidOptions(ctx, line, opts),
          render: (content, opts) => renderMermaidSvgForExport(content, opts),
        },
      }));
    if (!prepared) return null;
    ctx.diagramCache.set(token, prepared);
    return computeMermaidFrameDims({
      naturalWidthPx: prepared.dims.width,
      naturalHeightPx: prepared.dims.height,
      maxWidth: prepared.opts.maxWidth,
      fitToWidth: prepared.opts.fitToWidth,
      availableWidthPx: ODT_PAGE_CONTENT_WIDTH_PX,
    }).frameWidthPx;
  }

  if (!sourceOnly && (fenceLang === "smiles" || fenceLang === "smi")) {
    const prepared =
      (ctx.diagramCache.get(token) as
        DiagramPrepared<SmilesRenderOptions> | undefined) ??
      (await prepareDiagramFence({
        content: token.content,
        fenceInfo: language,
        schema: SMILES_OPTIONS_SCHEMA,
        sourceLine,
        hooks: {
          resolveOptions: (line, opts) => buildSmilesOptions(ctx, line, opts),
          render: async (content, opts) => {
            await ensureSmilesLoaded();
            return renderSmilesSvg(content, opts);
          },
        },
      }));
    if (!prepared) return null;
    ctx.diagramCache.set(token, prepared);
    return fitFrameToPage(
      prepared.dims.width,
      prepared.dims.height,
      ODT_PAGE_CONTENT_WIDTH_PX,
    ).frameWidthPx;
  }

  if (!sourceOnly && (fenceLang === "vega-lite" || fenceLang === "vegalite")) {
    const prepared =
      (ctx.diagramCache.get(token) as
        DiagramPrepared<VegaLiteRenderOptions> | undefined) ??
      (await prepareDiagramFence({
        content: token.content,
        fenceInfo: language,
        schema: VEGA_LITE_OPTIONS_SCHEMA,
        sourceLine,
        hooks: {
          resolveOptions: (line, opts) => buildVegaLiteOptions(ctx, line, opts),
          render: async (content, opts) => {
            await ensureVegaLoaded();
            const rendered = await renderVegaLiteSvgForExport(
              content,
              opts,
              ctx.filePath,
            );
            const inlined = await inlineSvgImageHrefs(
              rendered.svg,
              ctx.invokeImpl,
            );
            return inlined.svg;
          },
        },
      }));
    if (!prepared) return null;
    ctx.diagramCache.set(token, prepared);
    return computeVegaLiteFrameDims({
      naturalWidthPx: prepared.dims.width,
      naturalHeightPx: prepared.dims.height,
      fitToWidth: prepared.opts.fitToWidth,
      availableWidthPx: ODT_PAGE_CONTENT_WIDTH_PX,
    }).frameWidthPx;
  }

  if (!sourceOnly) {
    return measureCodeBlockWidth(token.content, 12);
  }
  return null;
}

/**
 * One `::: … ||| …` grid as an ODF table (plan §7.3): proportional column
 * styles from the resolver's track widths (natural `auto` tracks measured
 * via the shared width model), gap as cell padding, optional borders,
 * `style:vertical-align` per cell, `table:number-columns-spanned` for
 * `span > 1`, and every row padded to the full column count.
 */
async function renderLayoutTable(
  ctx: OdtBuildContext,
  openMeta: LayoutOpenMeta | null,
  body: Token[],
): Promise<string> {
  const grid = openMeta?.resolvedGrid ?? null;
  const cellRanges = collectLayoutCellRanges(body);
  if (!grid) {
    // No resolved meta (raw tokens without the layout plugin): degrade to
    // the cells stacked, never a silent hole.
    const stacked: string[] = [];
    for (const cell of cellRanges) {
      const xml = await renderTokens(ctx, cell.inner);
      if (xml) stacked.push(xml);
    }
    return stacked.join("\n");
  }

  const n = ctx.layoutTableCounter.n++;
  const metrics: WidthMetrics = {
    textPx: 13.333, // ODT body is 10pt
    chromePx: grid.gap, // half-gap cell padding on both sides
  };
  const hasNaturalTrack = grid.columns.some((column) => column.weight === null);
  const measures: CellMeasure[] = Array.from({ length: grid.colCount }, () => ({
    min: 0,
    pref: 0,
  }));
  for (const row of grid.rows) {
    for (const cell of row) {
      const inner = cellRanges[cell.index]?.inner ?? [];
      let measure: CellMeasure;
      if (hasNaturalTrack) {
        const previousCell = ctx.cell;
        ctx.cell = {
          align: cell.align,
          scale: cell.scale,
          overflow: cell.overflow,
        };
        try {
          measure = await measureLayoutCell(inner, metrics, (token) =>
            measureOdtCellBlockWidth(ctx, token),
          );
        } finally {
          ctx.cell = previousCell;
        }
      } else {
        measure = measureCell(textRunsFromTokens(inner), metrics);
      }
      for (let c = cell.colIndex; c < cell.colIndex + cell.span; c++) {
        measures[c] = {
          min: Math.max(measures[c].min, measure.min),
          pref: Math.max(measures[c].pref, measure.pref),
        };
      }
    }
  }
  const widths = layoutColumnWidthsPx(
    grid.columns,
    measures,
    ODT_PAGE_CONTENT_WIDTH_PX,
  );
  const shrinkWrap = grid.columns.every((column) => column.weight === null);
  const borderlessShrink = shrinkWrap && !grid.hasBorders;
  if (borderlessShrink && widths.length > 0) {
    // Gap is spacing between cells, not outer padding: trim the half-gap
    // that only the first/last cell would have carried on the outside.
    if (widths.length === 1) {
      widths[0] = Math.max(1, widths[0] - grid.gap);
    } else {
      widths[0] = Math.max(1, widths[0] - grid.gap / 2);
      widths[widths.length - 1] = Math.max(
        1,
        widths[widths.length - 1] - grid.gap / 2,
      );
    }
  }
  const totalPx = widths.reduce((a, b) => a + b, 0);
  const tableAlign = shrinkWrap
    ? grid.align === "center"
      ? "center"
      : grid.align === "right"
        ? "right"
        : "left"
    : "margins";

  // Table + column styles (plan §7.3). `table:border-model="collapsing"`
  // renders shared cell edges as single lines (the array grid). Natural
  // tables emit absolute widths only: relative columns would spread over
  // the available width and defeat shrink-wrapping.
  ensureAutoStyle(
    ctx,
    `LayoutTable_${n}`,
    `<style:style style:name="LayoutTable_${n}" style:family="table"><style:table-properties table:border-model="collapsing" style:width="${(totalPx / 96).toFixed(4)}in" fo:margin-top="0.1in" fo:margin-bottom="0.1in" table:align="${tableAlign}"/></style:style>`,
  );
  for (let c = 0; c < grid.colCount; c++) {
    ensureAutoStyle(
      ctx,
      `LayoutCol_${n}_${c}`,
      `<style:style style:name="LayoutCol_${n}_${c}" style:family="table-column"><style:table-column-properties style:column-width="${(widths[c] / 96).toFixed(4)}in"/></style:style>`,
    );
  }

  const rowsXml: string[] = [];
  for (let r = 0; r < grid.rows.length; r++) {
    const cellsXml: string[] = [];
    let spanSum = 0;
    for (const cell of grid.rows[r]) {
      cellsXml.push(
        await renderLayoutCellXml(
          ctx,
          grid,
          widths,
          n,
          r,
          cell,
          cellRanges[cell.index],
          shrinkWrap,
        ),
      );
      for (let covered = 1; covered < cell.span; covered++) {
        cellsXml.push("<table:covered-table-cell/>");
      }
      spanSum += cell.span;
    }
    for (let pad = spanSum; pad < grid.colCount; pad++) {
      cellsXml.push(
        `<table:table-cell><text:p text:style-name="${S.body}"/></table:table-cell>`,
      );
    }
    rowsXml.push(
      `        <table:table-row>\n          ${cellsXml.join("\n          ")}\n        </table:table-row>`,
    );
  }

  const colsXml = Array.from(
    { length: grid.colCount },
    (_, c) =>
      `          <table:table-column table:style-name="LayoutCol_${n}_${c}"/>`,
  ).join("\n");
  return `      <table:table table:name="Layout${n}" table:style-name="LayoutTable_${n}">\n        <table:table-columns>\n${colsXml}\n        </table:table-columns>\n${rowsXml.join("\n")}\n      </table:table>`;
}

/** One layout cell: scoped content render + its automatic cell style. */
async function renderLayoutCellXml(
  ctx: OdtBuildContext,
  grid: ResolvedLayoutGrid,
  widths: number[],
  n: number,
  r: number,
  cell: ResolvedLayoutCell,
  range: LayoutCellRange | undefined,
  shrinkWrap: boolean,
): Promise<string> {
  const spannedPx = widths
    .slice(cell.colIndex, cell.colIndex + cell.span)
    .reduce((a, b) => a + b, 0);
  const styleName = `LayoutCell_${n}_${r}_${cell.colIndex}`;
  // Resolved border (§3): `false` punches a hole in a container grid.
  const border = cell.border
    ? 'fo:border="0.5pt solid #d1d9e0"'
    : 'fo:border="none"';
  const borderlessShrink = shrinkWrap && !grid.hasBorders;
  const atLeftEdge = cell.colIndex === 0;
  const atRightEdge = cell.colIndex + cell.span >= grid.colCount;
  const leftPad = borderlessShrink && atLeftEdge ? 0 : grid.gap / 2;
  const rightPad = borderlessShrink && atRightEdge ? 0 : grid.gap / 2;
  const paddingAttr =
    borderlessShrink && (atLeftEdge || atRightEdge)
      ? `fo:padding-top="${(grid.gap / 2 / 96).toFixed(4)}in" fo:padding-bottom="${(grid.gap / 2 / 96).toFixed(4)}in" fo:padding-left="${(leftPad / 96).toFixed(4)}in" fo:padding-right="${(rightPad / 96).toFixed(4)}in"`
      : `fo:padding="${(grid.gap / 2 / 96).toFixed(4)}in"`;
  ensureAutoStyle(
    ctx,
    styleName,
    `<style:style style:name="${styleName}" style:family="table-cell"><style:table-cell-properties ${border} ${paddingAttr} style:vertical-align="${cell.valign === "top" ? "top" : cell.valign === "bottom" ? "bottom" : "middle"}"/></style:style>`,
  );

  const previous = { width: ctx.cellContentWidthPx, cell: ctx.cell };
  ctx.cellContentWidthPx = Math.max(1, spannedPx - leftPad - rightPad);
  ctx.cell = { align: cell.align, scale: cell.scale, overflow: cell.overflow };
  let content = "";
  try {
    content = range ? await renderTokens(ctx, range.inner) : "";
  } finally {
    ctx.cellContentWidthPx = previous.width;
    ctx.cell = previous.cell;
  }
  if (!content.trim()) {
    content = `<text:p text:style-name="${S.body}"/>`;
  }
  const spanAttr =
    cell.span > 1 ? ` table:number-columns-spanned="${cell.span}"` : "";
  return `<table:table-cell table:style-name="${styleName}"${spanAttr}>${content}</table:table-cell>`;
}

export async function renderTokens(
  ctx: OdtBuildContext,
  tokens: Token[],
): Promise<string> {
  const parts: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i];

    switch (token.type) {
      // ── Headings ──
      case "heading_open": {
        const level = parseInt(token.tag.replace("h", ""), 10) || 1;
        const next = tokens[i + 1];
        let content = "";
        if (next?.type === "inline" && next.children) {
          content = await renderInline(ctx, next.children, next.map?.[0] ?? 0);
        }
        const closeIdx = findClosing(tokens, i, "heading_close");
        parts.push(
          `      <text:p text:style-name="${layoutParagraphStyle(ctx, S.heading(level))}">${content}</text:p>`,
        );
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      // ── Paragraph ──
      case "paragraph_open": {
        const next = tokens[i + 1];
        let content = "";
        if (next?.type === "inline" && next.children) {
          content = await renderInline(ctx, next.children, next.map?.[0] ?? 0);
        }
        const closeIdx = findClosing(tokens, i, "paragraph_close");
        const inList = ctx.contextStack.some(
          (c) =>
            c === "bullet_list" || c === "ordered_list" || c === "task_list",
        );
        const style = inList ? "Standard" : paragraphStyle(ctx);
        parts.push(
          `      <text:p text:style-name="${escapeXml(style)}">${content}</text:p>`,
        );
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      // ── Blockquote ──
      case "blockquote_open": {
        const closeIdx = findClosing(tokens, i, "blockquote_close");
        if (closeIdx >= 0) {
          const isTopLevel = !ctx.contextStack.includes("blockquote");
          ctx.contextStack.push("blockquote");
          const innerXml = await renderTokens(
            ctx,
            tokens.slice(i + 1, closeIdx),
          );
          ctx.contextStack.pop();
          if (isTopLevel) {
            parts.push(
              `<table:table table:style-name="QuoteTable">\n  <table:table-column/>\n  <table:table-row>\n    <table:table-cell table:style-name="QuoteTableCell">\n${innerXml}\n    </table:table-cell>\n  </table:table-row>\n</table:table>`,
            );
          } else {
            parts.push(innerXml);
          }
          i = closeIdx + 1;
          if (i < tokens.length && tokens[i].type === "blockquote_open") {
            parts.push('<text:p text:style-name="Standard"><text:s/></text:p>');
          }
        } else {
          i++;
        }
        break;
      }

      // ── Bullet list ──
      case "bullet_list_open": {
        const closeIdx = findClosing(tokens, i, "bullet_list_close");
        if (closeIdx >= 0) {
          const innerTokens = tokens.slice(i + 1, closeIdx);
          const xml = await renderList(ctx, innerTokens, "bullet");
          parts.push(xml);
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      // ── Ordered list ──
      case "ordered_list_open": {
        const closeIdx = findClosing(tokens, i, "ordered_list_close");
        if (closeIdx >= 0) {
          const innerTokens = tokens.slice(i + 1, closeIdx);
          const xml = await renderList(ctx, innerTokens, "number");
          parts.push(xml);
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      // ── List item (fallback) ──
      case "list_item_open": {
        const closeIdx = findClosing(tokens, i, "list_item_close");
        if (closeIdx >= 0) {
          const innerTokens = tokens.slice(i + 1, closeIdx);
          const contentXml = await renderListItemContent(ctx, innerTokens);
          parts.push(
            `        <text:list-item>\n${contentXml}\n        </text:list-item>`,
          );
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }
      // ── Table ──
      // ── Layout container (`::: … ||| …` grid, plan §7.3) ──
      case "layout_open": {
        const closeIdx = findClosing(tokens, i, "layout_close");
        const body = tokens.slice(
          i + 1,
          closeIdx >= 0 ? closeIdx : tokens.length,
        );
        parts.push(
          await renderLayoutTable(
            ctx,
            (token.meta as LayoutOpenMeta | null) ?? null,
            body,
          ),
        );
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      case "table_open": {
        const closeIdx = findClosing(tokens, i, "table_close");
        if (closeIdx >= 0) {
          const innerTokens = tokens.slice(i + 1, closeIdx);
          const colCount = countTableColumns(innerTokens);
          const colsXml = Array(colCount)
            .fill("          <table:table-column/>")
            .join("\n");
          const innerXml = await renderTokens(ctx, innerTokens);
          parts.push(
            `      <table:table>\n        <table:table-columns>\n${colsXml}\n        </table:table-columns>\n${innerXml}\n      </table:table>`,
          );
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      case "thead_open":
      case "thead_close":
      case "tbody_open":
      case "tbody_close":
        i++;
        break;

      case "tr_open": {
        const closeIdx = findClosing(tokens, i, "tr_close");
        if (closeIdx >= 0) {
          const innerXml = await renderTokens(
            ctx,
            tokens.slice(i + 1, closeIdx),
          );
          parts.push(
            `        <table:table-row>\n${innerXml}\n        </table:table-row>`,
          );
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      case "th_open": {
        const next = tokens[i + 1];
        let content = "";
        if (next?.type === "inline" && next.children) {
          content = await renderInline(ctx, next.children, next.map?.[0] ?? 0);
        }
        const closeIdx = findClosing(tokens, i, "th_close");
        parts.push(
          `          <table:table-cell><text:p text:style-name="${S.cellHeadAligned(parseTextAlign(tokens[i]))}">${content}</text:p></table:table-cell>`,
        );
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      case "td_open": {
        const next = tokens[i + 1];
        let content = "";
        if (next?.type === "inline" && next.children) {
          content = await renderInline(ctx, next.children, next.map?.[0] ?? 0);
        }
        const closeIdx = findClosing(tokens, i, "td_close");
        parts.push(
          `          <table:table-cell><text:p text:style-name="${S.cellAligned(parseTextAlign(tokens[i]))}">${content}</text:p></table:table-cell>`,
        );
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      // ── Horizontal rule ──
      case "hr":
        parts.push(
          '      <text:p text:style-name="Horizontal_20_Rule"> </text:p>',
        );
        i++;
        break;

      // ── Code block (indented) ──
      case "code_block": {
        const lines = token.content.trimEnd().split("\n");
        for (const line of lines) {
          parts.push(
            `      <text:p text:style-name="${S.pre}">${escWithSpaces(line)}</text:p>`,
          );
        }
        parts.push(`      <text:p text:style-name="${S.preGap}"/>`);
        i++;
        break;
      }

      // ── Fence (code block with language) ──
      case "fence": {
        const language = token.info.trim();
        const fenceLang = language.split(/\s+/)[0].toLowerCase();
        const sourceLine = token.map?.[0] ?? 0;
        const sourceOnly = isSourceOnlyFenceAt(
          language,
          sourceLine,
          ctx.directiveMaps,
        );
        // Fenced math blocks (```math ... ```) stay as fence tokens
        // because @vscode/markdown-it-katex only overrides the HTML
        // renderer, not the token type. Route them to math rendering.
        if (!sourceOnly && fenceLang === "math") {
          // Fence attrs ({key=val}) merged with HTML comment directives.
          const fenceOpts = fenceAttrs(language, KATEX_OPTIONS_SCHEMA);
          parts.push(
            await renderMathObject(
              ctx,
              "block",
              token.content,
              buildMathRenderOpts(ctx, sourceLine, fenceOpts),
            ),
          );
          i++;
          break;
        }
        // Diagrams embed as an image (vector SVG, or PNG when the shared
        // SVG/diagram rasterize option is on). The frame sits in a paragraph
        // whose text-align mirrors the viewer's horizontal alignment (align
        // option, default center). On render failure we fall through and keep
        // the source as a preformatted code block. The pipeline itself —
        // attrs → options → SVG → sniffed dims → frame — is shared with the
        // other engines (../diagram-fence.ts).
        if (!sourceOnly && fenceLang === "mermaid") {
          const rendered = await renderDiagramFence({
            family: "Mermaid",
            label: `mermaid(token@${i})`,
            content: token.content,
            fenceInfo: language,
            schema: MERMAID_OPTIONS_SCHEMA,
            sourceLine: token.map?.[0] ?? 0,
            warnings: ctx.warnings,
            failureNote: "exported as source code",
            onFailure: () => null,
            prepared: ctx.diagramCache.get(token) as
              DiagramPrepared<MermaidExportOptions> | undefined,
            hooks: {
              resolveOptions: (line, fenceOpts) =>
                buildMermaidOptions(ctx, line, fenceOpts),
              // Mermaid diagrams are built for the width the viewer displays
              // them at (gantt lays its geometry out for exactly that — see
              // diagramRenderWidth), so the export matches the screen.
              render: (content, opts) =>
                renderMermaidSvgForExport(content, opts),
              frame: (dims, opts) =>
                roundedFrame(
                  computeMermaidFrameDims({
                    naturalWidthPx: dims.width,
                    naturalHeightPx: dims.height,
                    maxWidth: opts.maxWidth,
                    fitToWidth: opts.fitToWidth,
                    availableWidthPx: ctx.cellContentWidthPx ?? undefined,
                  }),
                ),
              embed: async (svgXml, frameDims, _dims, opts, label) => {
                const rasterized = await tryRasterizeSvg(
                  ctx,
                  svgXml,
                  frameDims,
                  label,
                );
                const inner = rasterized ?? addSvgImage(ctx, svgXml, frameDims);
                return `      <text:p text:style-name="${S.diagramDisplay(opts.align)}">${inner}</text:p>`;
              },
            },
          });
          if (rendered !== null) {
            parts.push(rendered);
            i++;
            break;
          }
        }
        // SMILES structures embed like Mermaid diagrams; their size is the
        // viewer's scaled size (the renderer's width/height attributes
        // include the `scale` multiplier), clamped to the page.
        if (!sourceOnly && (fenceLang === "smiles" || fenceLang === "smi")) {
          const rendered = await renderDiagramFence({
            family: "SMILES",
            label: `smiles(token@${i})`,
            content: token.content,
            fenceInfo: language,
            schema: SMILES_OPTIONS_SCHEMA,
            sourceLine: token.map?.[0] ?? 0,
            warnings: ctx.warnings,
            failureNote: "exported as source code",
            onFailure: () => null,
            prepared: ctx.diagramCache.get(token) as
              DiagramPrepared<SmilesRenderOptions> | undefined,
            hooks: {
              resolveOptions: (line, fenceOpts) =>
                buildSmilesOptions(ctx, line, fenceOpts),
              render: async (content, opts) => {
                // Lazy-load the smiles-drawer chunk outside the render so a
                // load failure propagates to the fallthrough below.
                await ensureSmilesLoaded();
                return renderSmilesSvg(content, opts);
              },
              frame: (dims) =>
                roundedFrame(
                  fitFrameToPage(
                    dims.width,
                    dims.height,
                    ctx.cellContentWidthPx ?? undefined,
                  ),
                ),
              embed: async (svgXml, frameDims, _dims, opts, label) => {
                const rasterized = await tryRasterizeSvg(
                  ctx,
                  svgXml,
                  frameDims,
                  label,
                );
                const inner = rasterized ?? addSvgImage(ctx, svgXml, frameDims);
                return `      <text:p text:style-name="${S.diagramDisplay(opts.align)}">${inner}</text:p>`;
              },
            },
          });
          if (rendered !== null) {
            parts.push(rendered);
            i++;
            break;
          }
        }
        // Vega-Lite charts embed like the other diagrams. The export render
        // resolves `theme=auto` to the neutral light look, and localimg
        // image hrefs are inlined to data: URIs so the vector embed stands
        // alone outside the webview.
        if (
          !sourceOnly &&
          (fenceLang === "vega-lite" || fenceLang === "vegalite")
        ) {
          const rendered = await renderDiagramFence({
            family: "Vega-Lite",
            label: `vega-lite(token@${i})`,
            content: token.content,
            fenceInfo: language,
            schema: VEGA_LITE_OPTIONS_SCHEMA,
            sourceLine: token.map?.[0] ?? 0,
            warnings: ctx.warnings,
            failureNote: "exported as source code",
            onFailure: () => null,
            prepared: ctx.diagramCache.get(token) as
              DiagramPrepared<VegaLiteRenderOptions> | undefined,
            hooks: {
              resolveOptions: (line, fenceOpts) =>
                buildVegaLiteOptions(ctx, line, fenceOpts),
              render: async (content, opts) => {
                // Lazy-load the vega chunks outside the render so a load
                // failure propagates to the fallthrough below.
                await ensureVegaLoaded();
                const rendered = await renderVegaLiteSvgForExport(
                  content,
                  opts,
                  ctx.filePath,
                );
                ctx.warnings.push(...rendered.warnings);
                const inlined = await inlineSvgImageHrefs(
                  rendered.svg,
                  ctx.invokeImpl,
                );
                ctx.warnings.push(...inlined.warnings);
                return inlined.svg;
              },
              frame: (dims, opts) =>
                roundedFrame(
                  computeVegaLiteFrameDims({
                    naturalWidthPx: dims.width,
                    naturalHeightPx: dims.height,
                    fitToWidth: opts.fitToWidth,
                    availableWidthPx: ctx.cellContentWidthPx ?? undefined,
                  }),
                ),
              embed: async (svgXml, frameDims, _dims, opts, label) => {
                const rasterized = await tryRasterizeSvg(
                  ctx,
                  svgXml,
                  frameDims,
                  label,
                );
                const inner = rasterized ?? addSvgImage(ctx, svgXml, frameDims);
                return `      <text:p text:style-name="${S.diagramDisplay(opts.align)}">${inner}</text:p>`;
              },
            },
          });
          if (rendered !== null) {
            parts.push(rendered);
            i++;
            break;
          }
        }
        const code = token.content.trimEnd();
        const codeLanguage = sourceOnly
          ? (sourceHighlightLanguage(language) ?? "")
          : fenceLang;
        // Block-highlighted once and split per line (highlight.ts) —
        // multi-line constructs keep the colors the screen shows.
        const codeLines = highlightToLines(
          code,
          codeLanguage,
          HLJS_COLORS,
          getPrettyMode(),
        );
        for (const lineSpans of codeLines) {
          const line = lineSpans.map((sp) => sp.text).join("");
          const lineXml = renderHighlightedLine(
            line,
            lineSpans,
            ctx.autoStyles,
          );
          parts.push(
            `      <text:p text:style-name="${S.pre}">${lineXml}</text:p>`,
          );
        }
        parts.push(`      <text:p text:style-name="${S.preGap}"/>`);
        i++;
        break;
      }

      // ── HTML block ──
      case "html_block": {
        const html = token.content.trim();
        if (html.startsWith("<hr") || html.startsWith("<hr/>")) {
          parts.push(
            '      <text:p text:style-name="Horizontal_20_Rule"> </text:p>',
          );
        } else if (html.startsWith("<svg") && /<\/svg>\s*$/i.test(html)) {
          const label = `html_block-svg(token@${i})`;
          const dims = sniffSvgDimensions(
            new TextEncoder().encode(html),
            label,
            ctx.warnings,
          ) ?? { width: 0, height: 0 };
          const rasterized = await tryRasterizeSvg(ctx, html, dims, label);
          const inner = rasterized ?? addSvgImage(ctx, html, dims);
          parts.push(
            `      <text:p text:style-name="${paragraphStyle(ctx)}">${inner}</text:p>`,
          );
        }
        i++;
        break;
      }

      // ── Math block ──
      case "math_block": {
        parts.push(
          await renderMathObject(
            ctx,
            "block",
            token.content,
            buildMathRenderOpts(ctx, token.map?.[0] ?? 0),
          ),
        );
        i++;
        break;
      }

      // ── Footnotes (pre-rendered into ctx.footnoteBodies map) ──
      case "footnote_open": {
        const closeIdx = findClosing(tokens, i, "footnote_close");
        if (closeIdx >= 0) {
          // Body already pre-rendered and injected via footnote_ref inline
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      case "footnote_block_open": {
        const closeIdx = findClosing(tokens, i, "footnote_block_close");
        if (closeIdx >= 0) {
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      case "footnote_close":
      case "footnote_block_close":
        i++;
        break;

      // ── Standalone inline token ──
      case "inline":
        if (token.children) {
          const content = await renderInline(
            ctx,
            token.children,
            token.map?.[0] ?? 0,
          );
          parts.push(
            `      <text:p text:style-name="${paragraphStyle(ctx)}">${content}</text:p>`,
          );
        }
        i++;
        break;

      // ── Ignored tokens ──
      case "paragraph_close":
      case "heading_close":
      case "blockquote_close":
      case "bullet_list_close":
      case "ordered_list_close":
      case "list_item_close":
      case "table_close":
      case "tr_close":
      case "th_close":
      case "td_close":
      case "math_inline":
      case "footnote_ref":
        i++;
        break;

      default:
        i++;
    }
  }

  return parts.join("\n");
}
