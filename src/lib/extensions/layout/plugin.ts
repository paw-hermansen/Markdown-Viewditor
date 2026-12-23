import type MarkdownIt from "markdown-it";
import type StateBlock from "markdown-it/lib/rules_block/state_block.mjs";
import type Token from "markdown-it/lib/token.mjs";
import {
  isInsideFence,
  getDirectiveState,
  type FenceState,
} from "../directives";
import { withDataLine } from "$lib/utils/data-line";
import { resolveLayoutGrid } from "./resolve";
import type { ResolvedLayoutCell, ResolvedLayoutGrid } from "./schema";

/**
 * markdown-it integration for the layout block extension (plan §5):
 *
 *  - a `layout_container` block rule for `::: {...}` containers with `|||`
 *    cell dividers (flat token stream: `layout_open` / `layout_cell_open`
 *    wrap each cell's ordinary block tokens, so every consumer — the
 *    exporters, `analyzeTokens`, the pre-render passes — walks inner tokens
 *    without special recursion);
 *  - a `layout_resolve` core rule right after `"directives"` that merges
 *    directive state + container attrs + cell attrs into
 *    `token.meta.resolvedGrid` / `token.meta.resolvedCell`, and records
 *    `_cellAlign` / `_cellScale` on inner fences (the fallback tier below
 *    fence attrs and directive state — plan §6.3/§6.4, applied by
 *    fence-plugin.ts);
 *  - renderer rules emitting the §6.1 HTML contract (`data-line` is written
 *    through `withDataLine`, the one `data-line` contract).
 *
 * Semantics pinned here (and in __tests__/plugin.test.ts):
 *  - Nesting: a bare `:::` line closes the open container; `::: {…}` inside
 *    a container never opens a nested one (rejected, rendered as text).
 *  - An unclosed `:::` is not a layout block — it falls through to normal
 *    paragraph text (no silent content loss).
 *  - A container with zero `|||` dividers is a valid single-cell block.
 *  - `|||` / `:::` inside fenced code blocks are literal content.
 */

/** `layout_open` token payload (plan §5.1). */
export interface LayoutOpenMeta {
  rawAttrs: string | null;
  cellRawAttrs: Array<string | null>;
  resolvedGrid?: ResolvedLayoutGrid;
}

/** `layout_cell_open` token payload (plan §5.1). */
export interface LayoutCellMeta {
  cellIndex: number;
  rawAttrs: string | null;
  /**
   * 0-based source line carrying `rawAttrs` (the `||| {…}` divider line),
   * or `null` when the cell has no attributes of its own. `token.map[0]` is
   * the first *content* line (the `data-line` anchor); this is the line the
   * attributes were written on (`extension-settings` reports it).
   */
  attrsLine: number | null;
  resolvedCell?: ResolvedLayoutCell;
}

/** Cell-fallback metadata written onto inner `fence` tokens (§6.3/§6.4). */
export interface LayoutFenceFallbackMeta {
  _cellAlign?: string;
  _cellScale?: number;
  _cellOverflow?: string;
}

const OPEN_RE = /^:::(?:\s*(\{[^}]*\}))?\s*$/;
const CLOSE_RE = /^:::\s*$/;
const DIVIDER_RE = /^\|\|\|(?:\s*(\{[^}]*\}))?\s*$/;
/**
 * Plausible bare `:::` marker anywhere in a source slice — indentation-,
 * blockquote-marker-, and fence-agnostic over-approximation of CLOSE_RE,
 * used to reject the silent scan cheaply (see layoutBlockRule). Lines like
 * `::: {…}` (openers) deliberately do not match: they are the O(n²) case.
 */
const CLOSE_ANY_RE = /^[^\S\n]*(?:>[^\S\n]*)*:::[^\S\n]*$/;

/**
 * Per-source suffix flags: for each raw line, whether any plausible bare
 * `:::` marker (see CLOSE_ANY_RE) exists at or below it. Built once per
 * parsed source so the silent scan rejects unclosed `::: {…}` lines in O(1)
 * instead of walking the rest of the document per candidate.
 */
let plausibleCloseCache: { src: string; flags: Uint8Array } | null = null;

function plausibleCloseAtOrBelow(state: StateBlock, line: number): boolean {
  if (plausibleCloseCache?.src !== state.src) {
    const lines = state.src.split("\n");
    const flags = new Uint8Array(lines.length + 1);
    for (let i = lines.length - 1; i >= 0; i--) {
      flags[i] = flags[i + 1] === 1 || CLOSE_ANY_RE.test(lines[i]) ? 1 : 0;
    }
    plausibleCloseCache = { src: state.src, flags };
  }
  return plausibleCloseCache.flags[line + 1] === 1;
}

interface CellRange {
  /** 0-based first content line (emitted as the cell's `data-line`). */
  start: number;
  /** 0-based end line (exclusive). */
  end: number;
  rawAttrs: string | null;
  /** 0-based line carrying `rawAttrs` (a `|||` divider), else `null`. */
  attrsLine: number | null;
}

function rawLine(state: StateBlock, line: number): string {
  return state.src.slice(state.bMarks[line], state.eMarks[line]);
}

/**
 * The line's marker text — the line stripped of its indentation — or `null`
 * when the line is an indented code block relative to the current block
 * context (its `:::`/`|||`/fence text is literal content there). Stripping is
 * what makes markers work inside list items and blockquotes, where
 * markdown-it shifts `blkIndent`/`tShift` but not `bMarks` and the raw line
 * keeps its full indentation.
 */
function markerLine(state: StateBlock, line: number): string | null {
  if (state.sCount[line] - state.blkIndent >= 4) return null;
  return state.src.slice(
    state.bMarks[line] + state.tShift[line],
    state.eMarks[line],
  );
}

function isBlankRange(state: StateBlock, from: number, to: number): boolean {
  for (let line = from; line < to; line++) {
    if (rawLine(state, line).trim() !== "") return false;
  }
  return true;
}

function layoutBlockRule(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
): boolean {
  // Indented code blocks never open a layout container (plan §5.2 step 1);
  // markerLine strips the indentation so containers also open inside list
  // items and blockquotes, whose markers are not at the raw line start.
  const openText = markerLine(state, startLine);
  if (openText === null) return false;
  const openMatch = OPEN_RE.exec(openText);
  if (!openMatch) return false;

  // No nested containers (plan §2.1): an opening `:::` while inside one is
  // rejected and falls through to ordinary text.
  if ((state.env as Record<string, unknown>)._inLayoutContainer) return false;

  // Cheap pre-check: with no plausible bare `:::` anywhere below, no scan can
  // succeed, and walking every remaining line per `::: {…}`-looking line is
  // O(n²) on documents with unclosed markers (the layout docs' own examples).
  if (!plausibleCloseAtOrBelow(state, startLine)) return false;

  // Scan for the closing `:::` and the `|||` dividers, skipping fenced code
  // blocks and indented code (plan §5.2 step 2).
  const fence: FenceState = { inFence: false, fenceChar: "", fenceLen: 0 };
  let closeLine = -1;
  const dividers: Array<{ line: number; rawAttrs: string | null }> = [];
  for (let line = startLine + 1; line < endLine; line++) {
    const text = markerLine(state, line);
    if (text === null) continue;
    if (isInsideFence(text, fence)) continue;
    if (CLOSE_RE.test(text)) {
      closeLine = line;
      break;
    }
    const divider = DIVIDER_RE.exec(text);
    if (divider) dividers.push({ line, rawAttrs: divider[1] ?? null });
  }
  // No closing `:::` (or an unclosed inner fence swallowed it): not a
  // layout block — fall through to normal paragraph text.
  if (closeLine === -1) return false;

  if (silent) return true;

  // Partition the interior into cells (plan §5.2 step 3). A blank pre-segment
  // before the first `|||` is discarded so the leading `||| {…}` form opens
  // Cell 0 with its attributes; consecutive `|||` open explicit empty cells.
  const cells: CellRange[] = [];
  let pending: CellRange = {
    start: startLine + 1,
    end: -1,
    rawAttrs: null,
    attrsLine: null,
  };
  let firstDivider = 0;
  if (
    dividers.length > 0 &&
    isBlankRange(state, startLine + 1, dividers[0].line)
  ) {
    pending = {
      start: dividers[0].line + 1,
      end: -1,
      rawAttrs: dividers[0].rawAttrs,
      attrsLine: dividers[0].line,
    };
    firstDivider = 1;
  }
  for (let d = firstDivider; d < dividers.length; d++) {
    pending.end = dividers[d].line;
    cells.push(pending);
    pending = {
      start: dividers[d].line + 1,
      end: -1,
      rawAttrs: dividers[d].rawAttrs,
      attrsLine: dividers[d].line,
    };
  }
  pending.end = closeLine;
  cells.push(pending);

  // Emit tokens (plan §5.2 step 4): a flat stream, inner blocks tokenized
  // between `layout_cell_open` / `layout_cell_close`.
  const env = state.env as Record<string, unknown>;
  const openToken = state.push("layout_open", "div", 1);
  openToken.markup = ":::";
  openToken.block = true;
  openToken.map = [startLine, closeLine + 1];
  const openMeta: LayoutOpenMeta = {
    rawAttrs: openMatch[1] ?? null,
    cellRawAttrs: cells.map((cell) => cell.rawAttrs),
  };
  openToken.meta = openMeta;

  const previousInLayout = env._inLayoutContainer;
  env._inLayoutContainer = true;
  const previousParentType = state.parentType;
  const previousLineMax = state.lineMax;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const cellToken = state.push("layout_cell_open", "div", 1);
    cellToken.markup = "|||";
    cellToken.block = true;
    cellToken.map = [cell.start, cell.end];
    const cellMeta: LayoutCellMeta = {
      cellIndex: i,
      rawAttrs: cell.rawAttrs,
      attrsLine: cell.attrsLine,
    };
    cellToken.meta = cellMeta;

    // "container" is the conventional parentType for nested block
    // tokenization; @types narrows the union, markdown-it only compares it
    // against "paragraph" (plan §5.2 step 4 uses the same cast).
    state.parentType = "container" as StateBlock["parentType"];
    state.lineMax = cell.end;
    state.md.block.tokenize(state, cell.start, cell.end);
    state.parentType = previousParentType;
    state.lineMax = previousLineMax;

    state.push("layout_cell_close", "div", -1).block = true;
  }
  env._inLayoutContainer = previousInLayout;

  state.push("layout_close", "div", -1).block = true;
  state.line = closeLine + 1;
  return true;
}

interface ResolveStateLike {
  tokens: Token[];
  env: Record<string, unknown>;
}

/**
 * Core rule after `"directives"`: resolve the merged grid geometry onto the
 * tokens (plan §5.3) so the HTML renderer and every exporter read the exact
 * same `token.meta.resolvedGrid` / `token.meta.resolvedCell`.
 */
function layoutResolveRule(state: ResolveStateLike): void {
  const tokens = state.tokens;
  let grid: ResolvedLayoutGrid | null = null;
  let cellByIndex: Map<number, ResolvedLayoutCell> | null = null;
  let currentCell: ResolvedLayoutCell | null = null;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === "layout_open") {
      const meta = token.meta as LayoutOpenMeta;
      grid = resolveLayoutGrid(
        getDirectiveState(state.env, "layout", i),
        meta.rawAttrs,
        meta.cellRawAttrs,
      );
      meta.resolvedGrid = grid;
      cellByIndex = new Map(grid.rows.flat().map((cell) => [cell.index, cell]));
      applyContainerAttrs(token, grid);
    } else if (token.type === "layout_cell_open") {
      const meta = token.meta as LayoutCellMeta;
      currentCell = cellByIndex?.get(meta.cellIndex) ?? null;
      if (currentCell && grid) {
        meta.resolvedCell = currentCell;
        applyCellAttrs(token, currentCell, grid);
      }
    } else if (token.type === "layout_cell_close") {
      currentCell = null;
    } else if (token.type === "layout_close") {
      grid = null;
      cellByIndex = null;
    } else if (
      (token.type === "fence" || token.type === "math_block") &&
      currentCell
    ) {
      // Cell fallback metadata (§6.3/§6.4): the cell's align is the
      // fallback below fence attrs + directive state, the cell's scale
      // multiplies the fence's display size, and the cell's overflow mode
      // is the fallback for fitToWidth. Stamped on fences and `$$` display
      // math alike — the fallbacks govern the cell's content. `math_inline`
      // is exempt: align is display-only for inline math, and the scale
      // rides the cell's font-size (§6.4), not the size option.
      stampCellFallbacks(token, currentCell);
    } else if (token.type === "inline" && currentCell && token.children) {
      // `$$…$$` can also arrive as a math_block child of an inline token
      // (the bare-block forms) — same fallbacks as the top-level ones.
      for (const child of token.children) {
        if (child.type === "math_block") stampCellFallbacks(child, currentCell);
      }
    }
  }
}

/** Stamp the cell's fallback metadata (§6.3) onto one content token. */
function stampCellFallbacks(token: Token, cell: ResolvedLayoutCell): void {
  const meta = (token.meta ?? {}) as LayoutFenceFallbackMeta;
  meta._cellAlign = cell.align;
  meta._cellScale = cell.scale;
  meta._cellOverflow = cell.overflow;
  token.meta = meta;
}

function applyContainerAttrs(token: Token, grid: ResolvedLayoutGrid): void {
  const isGrid = grid.mode === "grid";
  token.attrSet(
    "class",
    isGrid ? "md-layout md-layout-grid" : "md-layout md-layout-auto",
  );
  if (grid.id) token.attrSet("id", grid.id);
  token.attrSet("data-cols", isGrid ? String(grid.colCount) : "auto");
  token.attrSet("data-valign", grid.valign);
  token.attrSet("data-align", grid.align);
  token.attrSet("data-overflow", grid.overflow);
  // `data-border` on the container is the border *regime* flag ("some cell
  // is bordered" — §6.2): it switches the box model to collapsed edges.
  token.attrSet("data-border", String(grid.hasBorders));
  token.attrSet(
    "style",
    isGrid
      ? `--layout-cols: ${grid.gridTemplateColumns}; --layout-gap: ${grid.gap}px`
      : `--layout-gap: ${grid.gap}px`,
  );
}

function applyCellAttrs(
  token: Token,
  cell: ResolvedLayoutCell,
  grid: ResolvedLayoutGrid,
): void {
  token.attrSet("class", "md-layout-cell");
  const isGrid = grid.mode === "grid";
  if (isGrid) {
    token.attrSet("data-col", String(cell.col));
    token.attrSet("data-row", String(cell.row));
    token.attrSet("data-span", String(cell.span));
  }
  token.attrSet("data-align", cell.align);
  token.attrSet("data-valign", cell.valign);
  token.attrSet("data-overflow", cell.overflow);
  token.attrSet("data-border", String(cell.border));
  // Natural-width columns: diagram/math wrappers hug their content instead
  // of claiming width: 100% (§6.2). The attribute is keyed on the cell's
  // anchor column track.
  if (grid.columns[cell.colIndex]?.spec === "auto") {
    token.attrSet("data-col-width", "auto");
  }
  const styleParts: string[] = [];
  if (isGrid && cell.span > 1)
    styleParts.push(`grid-column: span ${cell.span}`);
  if (cell.scale !== 1) styleParts.push(`--cell-scale: ${cell.scale}`);
  if (styleParts.length > 0) token.attrSet("style", styleParts.join("; "));
}

/**
 * Layout plugin: block rule + resolve core rule + the four renderer rules.
 * Registered lazily by the registry when the document contains `:::` or a
 * `<!-- layout: ... -->` directive (see index.ts).
 */
export function layoutPlugin(md: MarkdownIt): void {
  md.block.ruler.before("fence", "layout_container", layoutBlockRule, {
    alt: ["paragraph", "reference", "blockquote", "list"],
  });

  try {
    md.core.ruler.after("directives", "layout_resolve", (state) => {
      layoutResolveRule(state);
    });
  } catch {
    // No directive plugin on this instance: still resolve, without
    // directive state (getDirectiveState returns {}).
    md.core.ruler.push("layout_resolve", (state) => {
      layoutResolveRule(state);
    });
  }

  // The tokens carry all attributes; renderers delegate to renderToken.
  for (const ruleName of [
    "layout_open",
    "layout_close",
    "layout_cell_open",
    "layout_cell_close",
  ]) {
    md.renderer.rules[ruleName] = (tokens, idx, options, _env, self) =>
      self.renderToken(tokens, idx, options);
  }
  // data-line contract: written only via $lib/utils/data-line.
  withDataLine(md, "layout_open");
  withDataLine(md, "layout_cell_open");
}
