/**
 * Block token → OOXML for the DOCX exporter. Mirrors `odt/blocks.ts`
 * structure (same token walk, same fallbacks) with the DOCX element set and
 * the compatibility rules from EXPORT-PLAN 8.3.
 */
import type Token from "markdown-it/lib/token.mjs";
import { findClosing } from "../token-utils";
import {
  checkboxPrefixOf,
  countTableColumns,
  detectTaskList,
  parseTextAlign,
  stripCheckbox,
} from "../token-analysis";
import { cssLengthToInches, resolveImage, sniffSvgDimensions } from "../images";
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
import { HLJS_COLORS, highlightToLines } from "../highlight";
import { getPrettyMode } from "$lib/highlight/pretty/mode";
import { KATEX_OPTIONS_SCHEMA } from "$lib/extensions/katex/renderer";
import { MERMAID_OPTIONS_SCHEMA } from "$lib/extensions/mermaid/schema";
import { renderMermaidSvgForExport } from "$lib/extensions/mermaid/renderer";
import { SMILES_OPTIONS_SCHEMA } from "$lib/extensions/smiles/schema";
import {
  ensureSmilesLoaded,
  renderSmilesSvg,
} from "$lib/extensions/smiles/renderer";
import { VEGA_LITE_OPTIONS_SCHEMA } from "$lib/extensions/vega-lite/schema";
import type { LayoutOpenMeta } from "$lib/extensions/layout/plugin";
import type { ResolvedLayoutGrid } from "$lib/extensions/layout/schema";
import {
  ensureVegaLoaded,
  renderVegaLiteSvgForExport,
} from "$lib/extensions/vega-lite/renderer";
import { inlineSvgImageHrefs } from "../svg-images";
import type { DocxBuildContext } from "./context";
import { type Piece, textPiece, piecesToRunsXml } from "./runs";
import { wText } from "./utils";
import {
  buildMathRenderOpts,
  buildMermaidOptions,
  buildSmilesOptions,
  buildVegaLiteOptions,
  embedSvgGraphic,
  layoutVariantStyleId,
  measureMathWidth,
  renderMath,
} from "./media";
import { renderInline } from "./inline";
import {
  computeMermaidFrameDims,
  computeVegaLiteFrameDims,
  fitDrawingToPage,
  pxToTwips,
  BODY_TEXT_SIZE_PX,
  CELL_CHROME_PX,
  CONTENT_WIDTH_PX,
  CONTENT_WIDTH_TWIPS,
} from "./dimensions";
import {
  columnWidths,
  layoutColumnWidthsPx,
  measureCell,
  textRunsFromTokens,
  type CellMeasure,
  type TextRun,
  type WidthMetrics,
} from "../table-widths";
import { S } from "./styles";

export function paragraphStyle(ctx: DocxBuildContext): string {
  if (ctx.inFootnote) return S.footnoteText;
  let quoteDepth = 0;
  for (const c of ctx.contextStack) if (c === "blockquote") quoteDepth++;
  const base =
    quoteDepth > 0
      ? S.quote
      : ctx.contextStack.some(
            (c) =>
              c === "bullet_list" || c === "ordered_list" || c === "task_list",
          )
        ? S.list
        : S.normal;
  return layoutVariantStyleId(ctx, base);
}

/** `w:p` with optional style and extra pPr children (caller keeps schema order). */
export function paragraphXml(
  styleId: string,
  extraPPr: string,
  runsXml: string,
): string {
  const style =
    styleId && styleId !== S.normal ? `<w:pStyle w:val="${styleId}"/>` : "";
  const pPr = style || extraPPr ? `<w:pPr>${style}${extraPPr}</w:pPr>` : "";
  return `<w:p>${pPr}${runsXml}</w:p>`;
}

/** Unshaded spacer paragraph separating a code block from what follows. */
function codeBlockGapXml(): string {
  return paragraphXml(S.codeBlockGap, "", "");
}

interface ListCtx {
  numId: number;
  /** Nesting depth = `w:ilvl` (indent + bullet glyph variety). */
  ilvl: number;
}

function numPrXml(lc: ListCtx): string {
  return `<w:numPr><w:ilvl w:val="${lc.ilvl}"/><w:numId w:val="${lc.numId}"/></w:numPr>`;
}

/**
 * Paragraph-level props for a list item: style + `numPr`. Inside a quote the
 * Quote style's indent would beat the numbering level's, so the level indent
 * is repeated as direct formatting (direct > style > numbering).
 */
function listItemPPr(ctx: DocxBuildContext, lc: ListCtx): string {
  const style = paragraphStyle(ctx);
  let extra = numPrXml(lc);
  if (style === S.quote) {
    extra += `<w:ind w:left="${720 * (lc.ilvl + 1)}" w:hanging="360"/>`;
  }
  return extra;
}

export async function renderListItemContent(
  ctx: DocxBuildContext,
  liInner: Token[],
  lc: ListCtx,
): Promise<string> {
  // Detect checkbox prefix for task list items and strip checkbox HTML.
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
        result += await renderList(
          ctx,
          liInner.slice(i + 1, closeIdx),
          t.type === "bullet_list_open" ? "bullet" : "number",
          lc.ilvl + 1,
        );
        i = closeIdx + 1;
        continue;
      }
    }
    const ppr = listItemPPr(ctx, lc);
    if (t.type === "paragraph_open") {
      const next = liInner[i + 1];
      let pieces: Piece[] = [];
      if (next?.type === "inline" && next.children) {
        pieces = await renderInline(
          ctx,
          stripCheckbox(next.children),
          next.map?.[0] ?? 0,
        );
      }
      if (firstParagraph && checkboxPrefix) {
        pieces.unshift(
          textPiece(
            checkboxPrefix,
            ctx.inlineState.runProps(),
            ctx.inlineState.linkRid,
          ),
        );
        firstParagraph = false;
      }
      const closeIdx = findClosing(liInner, i, "paragraph_close");
      result += paragraphXml(paragraphStyle(ctx), ppr, piecesToRunsXml(pieces));
      i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
      continue;
    }
    // Standalone inline (tight lists skip paragraph_open).
    if (t.type === "inline" && t.children) {
      const pieces = await renderInline(
        ctx,
        stripCheckbox(t.children),
        t.map?.[0] ?? 0,
      );
      if (firstParagraph && checkboxPrefix) {
        pieces.unshift(
          textPiece(
            checkboxPrefix,
            ctx.inlineState.runProps(),
            ctx.inlineState.linkRid,
          ),
        );
        firstParagraph = false;
      }
      result += paragraphXml(paragraphStyle(ctx), ppr, piecesToRunsXml(pieces));
      i++;
      continue;
    }
    // Nested code blocks inside a list item render through the normal
    // fence/code-block paths (lists may hold fenced code).
    if (t.type === "fence" || t.type === "code_block") {
      result += await renderTokens(ctx, [t]);
      i++;
      continue;
    }
    i++;
  }
  return result;
}

/**
 * One markdown list block → paragraphs sharing one `w:num` instance.
 *
 * Every list block (top-level or nested) gets its own numId for ordered
 * lists so numbering restarts exactly as markdown shows it; `w:ilvl` carries
 * the nesting depth for indentation and bullet-glyph variety.
 */
export async function renderList(
  ctx: DocxBuildContext,
  innerTokens: Token[],
  kindHint: "bullet" | "number",
  ilvl: number,
): Promise<string> {
  const kind =
    kindHint === "bullet" && detectTaskList(innerTokens) ? "task" : kindHint;
  ctx.contextStack.push(
    kind === "task"
      ? "task_list"
      : kind === "bullet"
        ? "bullet_list"
        : "ordered_list",
  );

  let numId = 1; // shared bullet instance
  if (kindHint === "number") {
    numId = ctx.numCounter.n++;
    ctx.nums.push({ numId, abstractNumId: 1 });
  }
  const lc: ListCtx = { numId, ilvl: Math.min(ilvl, 8) };

  const itemParts: string[] = [];
  let j = 0;
  while (j < innerTokens.length) {
    if (innerTokens[j].type === "list_item_open") {
      const liClose = findClosing(innerTokens, j, "list_item_close");
      if (liClose >= 0) {
        const liInner = innerTokens.slice(j + 1, liClose);
        itemParts.push(await renderListItemContent(ctx, liInner, lc));
        j = liClose + 1;
        continue;
      }
    }
    j++;
  }

  ctx.contextStack.pop();
  return itemParts.join("\n");
}

/* ────────────────────────────── tables ────────────────────────────────── */

/** Cell runs for the width model: text pieces, mono for `Code` style. */
function docxCellRuns(pieces: Piece[]): TextRun[] {
  const runs: TextRun[] = [];
  for (const piece of pieces) {
    if (piece.kind !== "text" || !piece.text) continue;
    // Word wraps code runs at spaces, so they are not atomic.
    runs.push({ text: piece.text, mono: piece.props.style === "Code" });
  }
  return runs;
}

/**
 * Column widths in twips from the shared css-tables-3 width model
 * (`../table-widths.ts`), normalized so the widths sum **exactly** to
 * the content width (rule 4 — Google Docs needs DXA widths that add
 * up). The last column absorbs the flooring remainder.
 */
export function columnTwips(measures: CellMeasure[]): number[] {
  const widths = columnWidths(measures, CONTENT_WIDTH_PX).map(
    (w) => Math.floor(w * 15), // 1 px = 15 twips
  );
  widths[widths.length - 1] +=
    CONTENT_WIDTH_TWIPS - widths.reduce((a, b) => a + b, 0);
  return widths;
}

async function renderTable(
  ctx: DocxBuildContext,
  innerTokens: Token[],
): Promise<string> {
  const colCount = countTableColumns(innerTokens);
  interface Cell {
    pieces: Piece[];
    align: "left" | "center" | "right";
    header: boolean;
  }
  const rows: Cell[][] = [];
  let inHeader = false;

  let i = 0;
  while (i < innerTokens.length) {
    const t = innerTokens[i];
    if (t.type === "thead_open") inHeader = true;
    else if (t.type === "thead_close") inHeader = false;
    else if (t.type === "tr_open") {
      const closeIdx = findClosing(innerTokens, i, "tr_close");
      const row: Cell[] = [];
      if (closeIdx >= 0) {
        let j = i + 1;
        while (j < closeIdx) {
          const c = innerTokens[j];
          if (c.type === "th_open" || c.type === "td_open") {
            const isTh = c.type === "th_open";
            const cClose = findClosing(
              innerTokens,
              j,
              c.type.replace("_open", "_close"),
            );
            let pieces: Piece[] = [];
            const next = innerTokens[j + 1];
            if (next?.type === "inline" && next.children) {
              pieces = await renderInline(
                ctx,
                next.children,
                next.map?.[0] ?? 0,
              );
            }
            row.push({
              pieces,
              align: parseTextAlign(c),
              header: isTh || inHeader,
            });
            j = cClose >= 0 ? cClose + 1 : j + 1;
            continue;
          }
          j++;
        }
        rows.push(row);
        i = closeIdx + 1;
        continue;
      }
    }
    i++;
  }

  // Column widths from the shared css-tables-3 width model
  // (`../table-widths.ts`): per column the max cell min/max-content
  // measure, distributed over the content width. Chrome is the explicit
  // `w:tblCellMar` emitted with the table properties below.
  const widthMetrics: WidthMetrics = {
    textPx: BODY_TEXT_SIZE_PX,
    chromePx: CELL_CHROME_PX,
  };
  const measures = Array.from({ length: colCount }, (_, c) => {
    const measure: CellMeasure = { min: 0, pref: 0 };
    for (const row of rows) {
      const m = measureCell(docxCellRuns(row[c]?.pieces ?? []), widthMetrics);
      measure.min = Math.max(measure.min, m.min);
      measure.pref = Math.max(measure.pref, m.pref);
    }
    return measure;
  });
  const widths = columnTwips(measures);

  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const rowsXml: string[] = [];
  for (const row of rows) {
    const header = row.length > 0 && row.every((c) => c.header);
    const cellsXml: string[] = [];
    for (let c = 0; c < colCount; c++) {
      const cell = row[c] ?? {
        pieces: [],
        align: "left" as const,
        header: false,
      };
      let runs = "";
      if (header) {
        // Bold the header row (in addition to the shading below).
        runs = piecesToRunsXml(
          cell.pieces.map((p) =>
            p.kind === "text" ? { ...p, props: { ...p.props, bold: true } } : p,
          ),
        );
      } else {
        runs = piecesToRunsXml(cell.pieces);
      }
      const jc =
        cell.align === "center"
          ? '<w:jc w:val="center"/>'
          : cell.align === "right"
            ? '<w:jc w:val="right"/>'
            : "";
      const shd = header
        ? '<w:shd w:val="clear" w:color="auto" w:fill="F0F0F0"/>'
        : "";
      cellsXml.push(
        `<w:tc><w:tcPr><w:tcW w:w="${widths[c]}" w:type="dxa"/>${shd}</w:tcPr>` +
          paragraphXml("", jc, runs) +
          "</w:tc>",
      );
    }
    rowsXml.push(
      `<w:tr>${header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cellsXml.join("")}</w:tr>`,
    );
  }

  return (
    "<w:tbl><w:tblPr>" +
    `<w:tblW w:w="${CONTENT_WIDTH_TWIPS}" w:type="dxa"/>` +
    "<w:tblBorders>" +
    ["top", "left", "bottom", "right", "insideH", "insideV"]
      .map(
        (side) =>
          `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="D1D9E0"/>`,
      )
      .join("") +
    "</w:tblBorders>" +
    '<w:tblLayout w:type="fixed"/>' +
    '<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/>' +
    '<w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar>' +
    '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>' +
    "</w:tblPr>" +
    `<w:tblGrid>${grid}</w:tblGrid>` +
    rowsXml.join("") +
    "</w:tbl>"
  );
}

/* ──────────────────────────── footnotes ───────────────────────────────── */

/**
 * Footnote body block XML: the first paragraph carries the `w:footnoteRef`
 * mark plus the citation space (as Word writes it), remaining blocks render
 * normally in footnote context (FootnoteText paragraphs).
 */
export async function renderFootnoteBody(
  ctx: DocxBuildContext,
  innerTokens: Token[],
): Promise<string> {
  const refRun =
    '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>' +
    "<w:r>" +
    wText(" ") +
    "</w:r>";

  ctx.inFootnote = true;
  const body = await renderTokens(ctx, innerTokens);
  ctx.inFootnote = false;

  // Splice the ref mark into the first paragraph, after its pPr (pPr must
  // stay the paragraph's first child — rule 2), or prepend a marker
  // paragraph when the body does not start with one.
  if (body.startsWith("<w:p><w:pPr>")) {
    const insertAt = body.indexOf("</w:pPr>") + "</w:pPr>".length;
    return body.slice(0, insertAt) + refRun + body.slice(insertAt);
  }
  if (body.startsWith("<w:p>")) {
    return body.slice(0, 5) + refRun + body.slice(5);
  }
  return paragraphXml(S.footnoteText, "", refRun) + body;
}

/* ───────────────────────────── main walk ──────────────────────────────── */

/* ─────────────────────── layout containers (:::/|||) ──────────────────── */

/** Pair `layout_cell_open`..`layout_cell_close` ranges with their content. */
function collectLayoutCellRanges(body: Token[]): Token[][] {
  const cells: Token[][] = [];
  let i = 0;
  while (i < body.length) {
    const token = body[i];
    if (token.type === "layout_cell_open") {
      const closeIdx = findClosing(body, i, "layout_cell_close");
      const end = closeIdx >= 0 ? closeIdx : body.length;
      cells.push(body.slice(i + 1, end));
      i = end + 1;
    } else {
      i++;
    }
  }
  return cells;
}

/**
 * DXA widths for a layout grid (plan §7.4, rule 4): weighted grids use the
 * full content width with the columns summing **exactly** to it (the
 * remainder lands in the last column); natural (`cols=auto`) grids shrink
 * to their content width.
 */
/** Word paragraph alignment for a diagram frame (the `align` option). */
function jcOf(align: string): string {
  return align === "left"
    ? '<w:jc w:val="left"/>'
    : align === "right"
      ? '<w:jc w:val="right"/>'
      : '<w:jc w:val="center"/>';
}

/** Natural page-space width of one block token in a DOCX layout cell. */
async function measureDocxCellBlockWidth(
  ctx: DocxBuildContext,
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
      "word/media/",
      ctx.filePath ?? null,
    );
    if (resolved !== src) {
      const img = ctx.images.get(src);
      if (img && img.widthPx > 0) return img.widthPx;
    }
    return null;
  }
  if (token.type === "math_block" || token.type === "math_inline") {
    return measureMathWidth(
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
    return measureMathWidth(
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
      availableWidthPx: CONTENT_WIDTH_PX,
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
    return fitDrawingToPage(
      prepared.dims.width,
      prepared.dims.height,
      CONTENT_WIDTH_PX,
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
      availableWidthPx: CONTENT_WIDTH_PX,
    }).frameWidthPx;
  }

  if (!sourceOnly) return measureCodeBlockWidth(token.content, 12);
  return null;
}

function layoutColumnTwips(
  grid: ResolvedLayoutGrid,
  widthsPx: number[],
): { tableTwips: number; colTwips: number[] } {
  const allWeighted = grid.columns.every((column) => column.weight !== null);
  if (allWeighted) {
    const total = widthsPx.reduce((a, b) => a + b, 0) || 1;
    const colTwips = widthsPx.map((w) =>
      Math.floor((w / total) * CONTENT_WIDTH_TWIPS),
    );
    colTwips[colTwips.length - 1] +=
      CONTENT_WIDTH_TWIPS - colTwips.reduce((a, b) => a + b, 0);
    return { tableTwips: CONTENT_WIDTH_TWIPS, colTwips };
  }
  const colTwips = widthsPx.map((w) => Math.max(1, Math.floor(w * 15)));
  return { tableTwips: colTwips.reduce((a, b) => a + b, 0), colTwips };
}

/**
 * One `::: … ||| …` grid as a `w:tbl` (plan §7.4): DXA widths summing
 * exactly to the table width, `w:tblCellMar` from the gap, per-cell
 * `w:gridSpan` / `w:vAlign`, and every row padded to the full column
 * count with empty cells (each `w:tc` ending in a `w:p`).
 */
async function renderLayoutTable(
  ctx: DocxBuildContext,
  openMeta: LayoutOpenMeta | null,
  body: Token[],
): Promise<string> {
  const grid = openMeta?.resolvedGrid ?? null;
  const cellRanges = collectLayoutCellRanges(body);
  if (!grid) {
    // No resolved meta (raw tokens without the layout plugin): degrade to
    // the cells stacked, never a silent hole.
    const stacked: string[] = [];
    for (const inner of cellRanges) {
      const xml = await renderTokens(ctx, inner);
      if (xml) stacked.push(xml);
    }
    return stacked.join("");
  }

  const metrics: WidthMetrics = {
    textPx: BODY_TEXT_SIZE_PX,
    chromePx: grid.gap,
  };
  const hasNaturalTrack = grid.columns.some((column) => column.weight === null);
  const measures: CellMeasure[] = Array.from({ length: grid.colCount }, () => ({
    min: 0,
    pref: 0,
  }));
  for (const row of grid.rows) {
    for (const cell of row) {
      const inner = cellRanges[cell.index] ?? [];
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
            measureDocxCellBlockWidth(ctx, token),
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
  const widthsPx = layoutColumnWidthsPx(
    grid.columns,
    measures,
    CONTENT_WIDTH_PX,
  );
  const shrinkWrap = grid.columns.every((column) => column.weight === null);
  const borderlessShrink = shrinkWrap && !grid.hasBorders;
  if (borderlessShrink && widthsPx.length > 0) {
    if (widthsPx.length === 1) {
      widthsPx[0] = Math.max(1, widthsPx[0] - grid.gap);
    } else {
      widthsPx[0] = Math.max(1, widthsPx[0] - grid.gap / 2);
      widthsPx[widthsPx.length - 1] = Math.max(
        1,
        widthsPx[widthsPx.length - 1] - grid.gap / 2,
      );
    }
  }
  const { tableTwips, colTwips } = layoutColumnTwips(grid, widthsPx);
  const halfGapTwips = pxToTwips(grid.gap / 2);

  // `w:tblPr` — strict schema child order (§7.4).
  const borderSides = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((side) =>
      grid.border
        ? `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="D1D9E0"/>`
        : `<w:${side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`,
    )
    .join("");
  const cellMar =
    `<w:tblCellMar><w:top w:w="${halfGapTwips}" w:type="dxa"/>` +
    `<w:left w:w="${halfGapTwips}" w:type="dxa"/>` +
    `<w:bottom w:w="${halfGapTwips}" w:type="dxa"/>` +
    `<w:right w:w="${halfGapTwips}" w:type="dxa"/></w:tblCellMar>`;
  const tblPr =
    "<w:tblPr>" +
    `<w:tblW w:w="${tableTwips}" w:type="dxa"/>` +
    (tableTwips < CONTENT_WIDTH_TWIPS && grid.align !== "left"
      ? `<w:jc w:val="${grid.align}"/>`
      : "") +
    `<w:tblBorders>${borderSides}</w:tblBorders>` +
    '<w:tblLayout w:type="fixed"/>' +
    cellMar +
    '<w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/>' +
    "</w:tblPr>";
  const tblGrid =
    "<w:tblGrid>" +
    colTwips.map((w) => `<w:gridCol w:w="${w}"/>`).join("") +
    "</w:tblGrid>";

  const rowsXml: string[] = [];
  for (const row of grid.rows) {
    const cellsXml: string[] = [];
    let spanSum = 0;
    for (const cell of row) {
      const cellWidthTwips = colTwips
        .slice(cell.colIndex, cell.colIndex + cell.span)
        .reduce((a, b) => a + b, 0);
      const atLeftEdge = cell.colIndex === 0;
      const atRightEdge = cell.colIndex + cell.span >= grid.colCount;
      const leftMarTwips = borderlessShrink && atLeftEdge ? 0 : halfGapTwips;
      const rightMarTwips = borderlessShrink && atRightEdge ? 0 : halfGapTwips;
      const previous = { width: ctx.cellContentWidthPx, cell: ctx.cell };
      ctx.cellContentWidthPx = Math.max(
        1,
        ((cellWidthTwips - leftMarTwips - rightMarTwips) / 1440) * 96,
      );
      ctx.cell = {
        align: cell.align,
        scale: cell.scale,
        overflow: cell.overflow,
      };
      let bodyXml = "";
      try {
        bodyXml = cellRanges[cell.index]
          ? await renderTokens(ctx, cellRanges[cell.index])
          : "";
      } finally {
        ctx.cellContentWidthPx = previous.width;
        ctx.cell = previous.cell;
      }
      // OOXML invariant: a `w:tc` holds at least one `w:p` and its last
      // child is a `w:p` (§7.4).
      if (!bodyXml.trim() || bodyXml.trimEnd().endsWith("</w:tbl>")) {
        bodyXml += "<w:p/>";
      }
      const gridSpan =
        cell.span > 1 ? `<w:gridSpan w:val="${cell.span}"/>` : "";
      // Per-cell borders override the table default (§7.4): explicit single
      // sides add an emphasis box, explicit none sides punch a hole. Cells
      // matching the table default emit nothing (Word's border model
      // already collapses shared edges).
      const borderSide = (value: "single" | "none"): string =>
        ["top", "left", "bottom", "right"]
          .map((edge) =>
            value === "single"
              ? `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="D1D9E0"/>`
              : `<w:${edge} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`,
          )
          .join("");
      const tcBorders =
        cell.border !== grid.border
          ? `<w:tcBorders>${borderSide(cell.border ? "single" : "none")}</w:tcBorders>`
          : "";
      const tcMar =
        borderlessShrink && (atLeftEdge || atRightEdge)
          ? `<w:tcMar><w:top w:w="${halfGapTwips}" w:type="dxa"/>` +
            `<w:left w:w="${leftMarTwips}" w:type="dxa"/>` +
            `<w:bottom w:w="${halfGapTwips}" w:type="dxa"/>` +
            `<w:right w:w="${rightMarTwips}" w:type="dxa"/></w:tcMar>`
          : "";
      const vAlign =
        cell.valign !== "top"
          ? `<w:vAlign w:val="${cell.valign === "center" ? "center" : "bottom"}"/>`
          : "";
      cellsXml.push(
        `<w:tc><w:tcPr><w:tcW w:w="${cellWidthTwips}" w:type="dxa"/>${gridSpan}${tcBorders}${tcMar}${vAlign}</w:tcPr>${bodyXml}</w:tc>`,
      );
      spanSum += cell.span;
    }
    for (let pad = spanSum; pad < grid.colCount; pad++) {
      const padWidth = colTwips[Math.min(pad, colTwips.length - 1)];
      cellsXml.push(
        `<w:tc><w:tcPr><w:tcW w:w="${padWidth}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`,
      );
    }
    rowsXml.push(`<w:tr>${cellsXml.join("")}</w:tr>`);
  }

  return `<w:tbl>${tblPr}${tblGrid}${rowsXml.join("")}</w:tbl>`;
}

export async function renderTokens(
  ctx: DocxBuildContext,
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
        let pieces: Piece[] = [];
        if (next?.type === "inline" && next.children) {
          pieces = await renderInline(ctx, next.children, next.map?.[0] ?? 0);
        }
        const closeIdx = findClosing(tokens, i, "heading_close");
        parts.push(
          paragraphXml(
            layoutVariantStyleId(ctx, S.heading(level)),
            "",
            piecesToRunsXml(pieces),
          ),
        );
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      // ── Paragraph ──
      case "paragraph_open": {
        const next = tokens[i + 1];
        let pieces: Piece[] = [];
        if (next?.type === "inline" && next.children) {
          pieces = await renderInline(ctx, next.children, next.map?.[0] ?? 0);
        }
        const closeIdx = findClosing(tokens, i, "paragraph_close");
        parts.push(
          paragraphXml(paragraphStyle(ctx), "", piecesToRunsXml(pieces)),
        );
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      // ── Blockquote ──
      case "blockquote_open": {
        const closeIdx = findClosing(tokens, i, "blockquote_close");
        if (closeIdx >= 0) {
          ctx.contextStack.push("blockquote");
          const innerXml = await renderTokens(
            ctx,
            tokens.slice(i + 1, closeIdx),
          );
          ctx.contextStack.pop();
          parts.push(innerXml);
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      // ── Bullet / ordered lists ──
      case "bullet_list_open": {
        const closeIdx = findClosing(tokens, i, "bullet_list_close");
        if (closeIdx >= 0) {
          parts.push(
            await renderList(ctx, tokens.slice(i + 1, closeIdx), "bullet", 0),
          );
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      case "ordered_list_open": {
        const closeIdx = findClosing(tokens, i, "ordered_list_close");
        if (closeIdx >= 0) {
          parts.push(
            await renderList(ctx, tokens.slice(i + 1, closeIdx), "number", 0),
          );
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
          parts.push(
            await renderListItemContent(ctx, tokens.slice(i + 1, closeIdx), {
              numId: 1,
              ilvl: 0,
            }),
          );
          i = closeIdx + 1;
        } else {
          i++;
        }
        break;
      }

      // ── Table ──
      // ── Layout container (`::: … ||| …` grid, plan §7.4) ──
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
          parts.push(await renderTable(ctx, tokens.slice(i + 1, closeIdx)));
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
      case "tr_open":
      case "tr_close":
      case "th_open":
      case "th_close":
      case "td_open":
      case "td_close":
        // Handled inside renderTable.
        i++;
        break;

      // ── Horizontal rule (paragraph bottom border, never a table) ──
      case "hr":
        parts.push(
          "<w:p><w:pPr>" +
            '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D1D9E0"/></w:pBdr>' +
            '<w:spacing w:after="160"/></w:pPr></w:p>',
        );
        i++;
        break;

      // ── Code block (indented) ──
      case "code_block": {
        const lines = token.content.replace(/\n$/, "").split("\n");
        for (const line of lines) {
          parts.push(
            paragraphXml(S.codeBlock, "", `<w:r>${wText(line)}</w:r>`),
          );
        }
        parts.push(codeBlockGapXml());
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
        // Fenced math blocks route to math rendering (ODT parity).
        if (!sourceOnly && fenceLang === "math") {
          const fenceOpts = fenceAttrs(language, KATEX_OPTIONS_SCHEMA);
          parts.push(
            await renderMath(
              ctx,
              "block",
              token.content,
              buildMathRenderOpts(ctx, token.map?.[0] ?? 0, fenceOpts),
            ),
          );
          i++;
          break;
        }
        // Diagrams embed as a drawing in an aligned paragraph (dual-embed
        // vector SVG with PNG fallback via embedSvgGraphic). The pipeline
        // itself — attrs → options → SVG → sniffed dims → frame — is shared
        // with the other engines (../diagram-fence.ts). On render failure we
        // fall through and keep the source as a preformatted code block.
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
                const drawing = await embedSvgGraphic(
                  ctx,
                  svgXml,
                  frameDims,
                  label,
                  "Mermaid diagram",
                );
                return paragraphXml("", jcOf(opts.align), drawing);
              },
            },
          });
          if (rendered !== null) {
            parts.push(rendered);
            i++;
            break;
          }
        }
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
                await ensureSmilesLoaded();
                return renderSmilesSvg(content, opts);
              },
              frame: (dims) =>
                roundedFrame(
                  fitDrawingToPage(
                    dims.width,
                    dims.height,
                    ctx.cellContentWidthPx ?? undefined,
                  ),
                ),
              embed: async (svgXml, frameDims, _dims, opts, label) => {
                const drawing = await embedSvgGraphic(
                  ctx,
                  svgXml,
                  frameDims,
                  label,
                  "Molecule",
                );
                return paragraphXml("", jcOf(opts.align), drawing);
              },
            },
          });
          if (rendered !== null) {
            parts.push(rendered);
            i++;
            break;
          }
        }
        // Vega-Lite charts embed like Mermaid diagrams and SMILES structures.
        // The export render resolves `theme=auto` to the neutral light look,
        // and localimg image hrefs are inlined to data: URIs so the vector
        // blip stands alone outside the webview.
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
                const drawing = await embedSvgGraphic(
                  ctx,
                  svgXml,
                  frameDims,
                  label,
                  "Vega-Lite chart",
                );
                return paragraphXml("", jcOf(opts.align), drawing);
              },
            },
          });
          if (rendered !== null) {
            parts.push(rendered);
            i++;
            break;
          }
        }
        // Syntax-highlighted code, one paragraph per line (never a `\n`
        // inside a run — rule 7).
        const code = token.content.replace(/\n$/, "");
        // Source-shown extension fences highlight with their mapped grammar
        // (plain for unknown extensions); ordinary fences use their fence
        // language, not the full info string with attrs.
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
          const pieces: Piece[] = [];
          for (const span of lineSpans) {
            pieces.push(
              textPiece(span.text, span.color ? { color: span.color } : {}),
            );
          }
          parts.push(paragraphXml(S.codeBlock, "", piecesToRunsXml(pieces)));
        }
        parts.push(codeBlockGapXml());
        i++;
        break;
      }

      // ── HTML block ──
      case "html_block": {
        const html = token.content.trim();
        if (html.startsWith("<hr") || html.startsWith("<hr/>")) {
          parts.push(
            "<w:p><w:pPr>" +
              '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D1D9E0"/></w:pBdr>' +
              '<w:spacing w:after="160"/></w:pPr></w:p>',
          );
        } else if (html.startsWith("<svg") && /<\/svg>\s*$/i.test(html)) {
          const label = `html_block-svg(token@${i})`;
          const dims = sniffSvgDimensions(
            new TextEncoder().encode(html),
            label,
            ctx.warnings,
          ) ?? { width: 0, height: 0 };
          const drawing = await embedSvgGraphic(
            ctx,
            html,
            dims,
            label,
            "inline SVG",
          );
          parts.push(paragraphXml(paragraphStyle(ctx), "", drawing));
        }
        i++;
        break;
      }

      // ── Math block ──
      case "math_block": {
        parts.push(
          await renderMath(
            ctx,
            "block",
            token.content,
            buildMathRenderOpts(ctx, token.map?.[0] ?? 0),
          ),
        );
        i++;
        break;
      }

      // ── Footnotes (bodies pre-rendered into ctx.footnoteDefs) ──
      case "footnote_open": {
        const closeIdx = findClosing(tokens, i, "footnote_close");
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      case "footnote_block_open": {
        const closeIdx = findClosing(tokens, i, "footnote_block_close");
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        break;
      }

      case "footnote_close":
      case "footnote_block_close":
      case "footnote_anchor":
        i++;
        break;

      // ── Standalone inline token ──
      case "inline":
        if (token.children) {
          const pieces = await renderInline(
            ctx,
            token.children,
            token.map?.[0] ?? 0,
          );
          parts.push(
            paragraphXml(paragraphStyle(ctx), "", piecesToRunsXml(pieces)),
          );
        }
        i++;
        break;

      default:
        i++;
    }
  }

  // Word merges adjacent w:tbl elements when no paragraph separates them.
  // Insert an empty paragraph between consecutive tables so each keeps its
  // own grid/column widths (two `:::` grids, layout + markdown table, etc.).
  const blocks: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (
      blocks.length > 0 &&
      blocks[blocks.length - 1].trimEnd().endsWith("</w:tbl>") &&
      part.trimStart().startsWith("<w:tbl>")
    ) {
      blocks.push("<w:p/>");
    }
    blocks.push(part);
  }
  return blocks.join("\n");
}
