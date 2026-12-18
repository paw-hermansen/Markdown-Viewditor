/**
 * Viewer side of app-wide find: paints the shared match list
 * (find-matches.ts) into the rendered document and reveals the active match.
 *
 * Painting wraps the *visible footprint of the replace span* in
 * `<mark class="viewer-find-hit">` (the active one `-active`) — the same
 * region the Find bar's chip shows and Replace overwrites, so a match that
 * cuts markup marks the whole element it cuts. Spans with no visible text
 * (raw HTML blocks, generated content like KaTeX/Mermaid) or that the text
 * walk cannot locate get the containing `[data-line]` block outlined
 * instead (`viewer-find-hit-block`) — never a guessed position. The one
 * exception is relocated content (footnote bodies render at the document
 * end, so the line mapping misses them): its text is looked up wherever
 * the Viewer shows it, and only in blocks no match owns at its own
 * location — a match must never steal text another match paints.
 *
 * Generated subtrees (`.katex`, diagrams, `svg`, …) are skipped entirely —
 * some of them measure their own DOM for label layout. The marks are
 * display-only: exports and print render from markdown tokens, never from
 * this DOM, and the next render rebuilds it wholesale (`onRendered` in
 * Viewer.svelte triggers a repaint).
 */
import type { FindMatch } from "./find-matches";
import type { VisibleProjection } from "./visible-projection";
import { blockForLine } from "./zoom-scroll-anchor";

export interface ViewerFindPaintOptions {
  /** The source the matches were computed against. */
  source: string;
  matches: FindMatch[];
  activeIndex: number;
  projection: VisibleProjection | null;
}

export interface PaintedFind {
  /** Per match: the marks painted (empty when block-marked). */
  marks: HTMLElement[][];
  /** Per match: the block marked when the match has no visible text. */
  blocks: Array<Element | null>;
  activeIndex: number;
}

const HIT_CLASS = "viewer-find-hit";
const ACTIVE_CLASS = "viewer-find-hit-active";
const BLOCK_CLASS = "viewer-find-hit-block";
const BLOCK_ACTIVE_CLASS = "viewer-find-hit-block-active";

/** Subtrees whose text is generated, not source text the user reads. */
const SKIP_SELECTOR =
  "svg, canvas, math, annotation, style, script, noscript, textarea, .katex, .mermaid-block, .smiles-block, .vega-lite-block";

interface Piece {
  node: Text;
  start: number;
  end: number;
}

/** Block text plus the source position of every char (null node = virtual).
 * Only the block's own text: nested `[data-line]` blocks belong to their
 * own hay. */
interface Hay {
  text: string;
  nodes: Array<Text | null>;
  offsets: number[];
}

function buildHay(block: HTMLElement): Hay {
  let text = "";
  const nodes: Array<Text | null> = [];
  const offsets: number[] = [];
  const walk = (el: Element): void => {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 3 /* TEXT_NODE */) {
        const node = child as Text;
        for (let i = 0; i < node.length; i++) {
          text += node.data[i];
          nodes.push(node);
          offsets.push(i);
        }
      } else if (child.nodeType === 1 /* ELEMENT_NODE */) {
        const element = child as HTMLElement;
        if (element.matches(SKIP_SELECTOR)) continue;
        // A nested [data-line] block (a list item, a blockquote paragraph)
        // is its own paint target with its own hay. Walking it here would
        // put the same DOM text in two blocks' walks, so two matches could
        // consume it twice and the wrap loop would split an already-emptied
        // text node.
        if (element.hasAttribute("data-line")) continue;
        if (element.tagName === "BR") {
          // `<br>` shows a line break but has no text node: a virtual char.
          text += "\n";
          nodes.push(null);
          offsets.push(0);
          continue;
        }
        walk(element);
      }
    }
  };
  walk(block);
  return { text, nodes, offsets };
}

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

/**
 * Locate `needle` at/after `from`, whitespace-loose (the projection collapses
 * whitespace runs like the rendered HTML, the DOM text keeps them verbatim).
 */
function consumeLooseAt(
  hay: string,
  from: number,
  needle: string,
): { start: number; end: number } | null {
  let i = from;
  let j = 0;
  while (j < needle.length) {
    if (isWhitespace(needle[j])) {
      while (j < needle.length && isWhitespace(needle[j])) j++;
      if (i >= hay.length || !isWhitespace(hay[i])) return null;
      while (i < hay.length && isWhitespace(hay[i])) i++;
      continue;
    }
    if (hay[i] !== needle[j]) return null;
    i += 1;
    j += 1;
  }
  return { start: from, end: i };
}

/** The first occurrence of `needle` at or after `from`. */
function findLoose(
  hay: string,
  from: number,
  needle: string,
): { start: number; end: number } | null {
  for (let start = from; start <= hay.length; start++) {
    const span = consumeLooseAt(hay, start, needle);
    if (span) return span;
  }
  return null;
}

function piecesFor(hay: Hay, start: number, end: number): Piece[] {
  const pieces: Piece[] = [];
  for (let i = start; i < end; i++) {
    const node = hay.nodes[i];
    if (!node) continue;
    const offset = hay.offsets[i];
    const last = pieces[pieces.length - 1];
    if (last && last.node === node && last.end === offset) {
      last.end = offset + 1;
    } else {
      pieces.push({ node, start: offset, end: offset + 1 });
    }
  }
  return pieces;
}

let lastPaint: PaintedFind | null = null;

function consumeInBlock(
  block: HTMLElement,
  needle: string,
  hays: Map<HTMLElement, Hay>,
  resume: Map<HTMLElement, number>,
): Piece[] | null {
  let hay = hays.get(block);
  if (!hay) {
    hay = buildHay(block);
    hays.set(block, hay);
  }
  const span = findLoose(hay.text, resume.get(block) ?? 0, needle);
  if (!span) return null;
  resume.set(block, span.end);
  return piecesFor(hay, span.start, span.end);
}

/**
 * Paint `matches` into the rendered document under `root`. Clears previous
 * marks first, so it is safe to call on every render commit.
 */
export function paintViewerFind(
  root: HTMLElement,
  options: ViewerFindPaintOptions,
): PaintedFind {
  clearViewerFind(root);
  const { source, matches, activeIndex, projection } = options;
  const blocks = Array.from(root.querySelectorAll<HTMLElement>("[data-line]"));
  const hays = new Map<HTMLElement, Hay>();
  const resume = new Map<HTMLElement, number>();

  // Paint the visible footprint of the REPLACE span: the marks, the Find
  // bar's chip and Replace itself describe the same region (a match that
  // cuts markup marks the whole element it cuts). A span with no visible
  // text falls through to the block outline.
  const needles = matches.map((match) =>
    projection &&
    match.expandPFrom !== undefined &&
    match.expandPTo !== undefined
      ? projection.text.slice(match.expandPFrom, match.expandPTo)
      : source.slice(match.expandFrom, match.expandTo),
  );

  const allPieces: Piece[][] = [];
  const markedBlocks: Array<Element | null> = [];
  const localBlocks: Array<HTMLElement | null> = [];
  for (const [index, match] of matches.entries()) {
    const needle = needles[index];
    const block = blockForLine(root, match.line) ?? null;
    const pieces = block ? consumeInBlock(block, needle, hays, resume) : null;
    localBlocks.push(block);
    if (pieces && pieces.length > 0) {
      allPieces.push(pieces);
      markedBlocks.push(null);
    } else {
      allPieces.push([]);
      markedBlocks.push(block);
    }
  }

  // Second pass for relocated content: the line mapping misses footnote
  // bodies (they render at the document end), so find their text wherever
  // the Viewer shows it — but only in blocks no match owns at its own
  // location. Without that guard a match with no visible footprint (a
  // fence info string, generated content) would steal the first block that
  // merely contains its text, which belongs to another match, and both the
  // marks and the reveal would land in the wrong place. A match whose text
  // is shown nowhere keeps its block outline.
  const owned = new Set<HTMLElement>();
  for (const [index, block] of localBlocks.entries()) {
    if (allPieces[index].length > 0 && block) owned.add(block);
  }
  for (const index of matches.keys()) {
    if (allPieces[index].length > 0) continue;
    const needle = needles[index];
    for (const candidate of blocks) {
      if (owned.has(candidate)) continue;
      const found = consumeInBlock(candidate, needle, hays, resume);
      if (found) {
        allPieces[index] = found;
        markedBlocks[index] = null;
        break;
      }
    }
  }

  // Wrap in reverse document order: wrapping splits text nodes, and later
  // wraps must not disturb the offsets of pieces still to come.
  const wrapOrder = allPieces
    .flatMap((pieces, index) => pieces.map((piece) => ({ piece, index })))
    .sort((a, b) => {
      if (a.piece.node === b.piece.node) return b.piece.start - a.piece.start;
      return a.piece.node.compareDocumentPosition(b.piece.node) & 4
        ? 1 // b first: b follows a in the document
        : -1;
    });
  const marks: HTMLElement[][] = matches.map(() => []);
  for (const { piece, index } of wrapOrder) {
    // A stale piece (its node was emptied or reshaped by an earlier wrap)
    // is skipped, never thrown on: this runs from the render callback and
    // the find executor, where an exception would silence marks AND the
    // reveal that follows.
    if (!piece.node.parentNode || piece.end > piece.node.length) continue;
    const target = piece.node.splitText(piece.start);
    target.splitText(piece.end - piece.start);
    const mark = document.createElement("mark");
    mark.className =
      index === activeIndex ? `${HIT_CLASS} ${ACTIVE_CLASS}` : HIT_CLASS;
    target.parentNode?.insertBefore(mark, target);
    mark.appendChild(target);
    marks[index].push(mark);
  }

  for (const [index, block] of markedBlocks.entries()) {
    if (!block) continue;
    block.classList.add(BLOCK_CLASS);
    if (index === activeIndex) block.classList.add(BLOCK_ACTIVE_CLASS);
  }

  lastPaint = { marks, blocks: markedBlocks, activeIndex };
  return lastPaint;
}

/** Remove every find mark from the rendered document. */
export function clearViewerFind(root: HTMLElement): void {
  for (const mark of root.querySelectorAll(
    `mark.${HIT_CLASS}, mark.${ACTIVE_CLASS}`,
  )) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  }
  for (const el of root.querySelectorAll(
    `.${BLOCK_CLASS}, .${BLOCK_ACTIVE_CLASS}`,
  )) {
    el.classList.remove(BLOCK_CLASS, BLOCK_ACTIVE_CLASS);
  }
  lastPaint = null;
}

/**
 * Center the active match in the scroll container. Returns false when
 * nothing is painted for it.
 */
export function revealViewerFind(container: HTMLElement): boolean {
  const painted = lastPaint;
  if (!painted) return false;
  const marks = painted.marks[painted.activeIndex] ?? [];
  const block = painted.blocks[painted.activeIndex];
  let top: number;
  let bottom: number;
  if (marks.length > 0) {
    const rects = marks.map((mark) => mark.getBoundingClientRect());
    top = Math.min(...rects.map((rect) => rect.top));
    bottom = Math.max(...rects.map((rect) => rect.bottom));
  } else if (block) {
    const rect = block.getBoundingClientRect();
    top = rect.top;
    bottom = rect.bottom;
  } else {
    return false;
  }
  const containerRect = container.getBoundingClientRect();
  container.scrollTop +=
    (top + bottom) / 2 - (containerRect.top + containerRect.height / 2);
  return true;
}
