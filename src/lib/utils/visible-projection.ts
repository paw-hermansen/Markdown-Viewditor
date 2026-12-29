/**
 * Visible-text projection of the markdown source: the text the Viewer
 * displays, with a char-level map back to source offsets. This is the
 * "what you see is what you find" half of app-wide find (the matcher lives in
 * `find-matches.ts`).
 *
 * Contract:
 * - `text` is the rendered-visible text of the document: inline markup
 *   delimiters, link destinations, image alt text, raw HTML, and generated
 *   content (extension fences, math) are EXCLUDED — they are not visible in
 *   the Viewer. What remains is what the user can read on screen.
 * - `spans[i]` is the source extent of `text[i]`. Extents are monotonic and
 *   never overlap; an escape (`\*`) or entity (`©`) gives its visible
 *   char the full source form as extent, so a span never splits one.
 *   SEGMENT_BARRIER chars have zero-width extents.
 * - Whitespace runs in prose collapse to one space (the Viewer's HTML
 *   whitespace collapsing); fenced/indented code content stays verbatim
 *   (`<pre>` preserves it). Soft/hard line breaks inside a paragraph are
 *   spaces.
 * - SEGMENT_BARRIER separates segments: text that is not contiguous on
 *   screen (paragraphs, table cells, …). A match never crosses one.
 * - `pairs` records the markup runs of inline elements (strong/em/strike/
 *   mark/links/code spans): `open`/`close` are source spans of the
 *   delimiters. find/replace expands a span to whole elements so a
 *   replacement can never leave orphaned markers. Prefix-only block markup
 *   (headings, list markers, blockquote signs) is deliberately NOT paired:
 *   replacing text must never eat it.
 *
 * Mapping is best-effort by construction: a run whose source form cannot be
 * located (an unmapped transform or exotic entity) is dropped from the
 * projection instead of mis-mapped. Those regions then match through the
 * literal source pass only (see find-matches.ts) — degraded highlighting,
 * never wrong offsets.
 */
import type MarkdownIt from "markdown-it";

import {
  listExtensions,
  loadExtensionsForContent,
} from "$lib/extensions/registry";
import { isSourceOnlyFence } from "$lib/extensions/fence-options";
import {
  buildDirectiveMaps,
  lookupFenceDirectiveState,
} from "$lib/extensions/directives";
import { applyPrettyToChars } from "$lib/highlight/pretty/apply";
import type { PrettyMode } from "$lib/types";
import {
  initMarkdownIt,
  normalizeFootnoteLineMaps,
} from "$lib/utils/markdown-it-setup";

type MdToken = ReturnType<MarkdownIt["parse"]>[number];

export interface SourceSpan {
  start: number;
  end: number;
}

export interface ProjectionPair {
  open: SourceSpan;
  close: SourceSpan;
}

export interface VisibleProjection {
  text: string;
  /** One source extent per `text` char; monotonic, non-overlapping. */
  spans: SourceSpan[];
  pairs: ProjectionPair[];
  /** Source region of every segment; a span must never cross these. */
  regions: SourceSpan[];
}

/** Char placed between segments; queries can never contain it. */
export const SEGMENT_BARRIER = "\u0000";

/**
 * Content char -> source literal for markdown-it's typographer transforms
 * (`typographer: true`), which rewrite content without touching the source.
 */
const TRANSFORMS: Record<string, string> = {
  "\u2013": "--", // en dash
  "\u2014": "---", // em dash
  "\u2026": "...", // hellipsis
  "\u2025": "..", // two-dot leader
  "\u00a9": "(c)",
  "\u00ae": "(r)",
  "\u2122": "(tm)",
  "\u201c": '"',
  "\u201d": '"',
  "\u2018": "'",
  "\u2019": "'",
};

/**
 * Named entities markdown-it decodes into text content. Unknown names are
 * left literal by markdown-it, so they must stay literal here too (a bogus
 * `&name;` has to keep matching the source byte-for-byte).
 */
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  hellip: "\u2026",
  mdash: "\u2014",
  ndash: "\u2013",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  laquo: "\u00ab",
  raquo: "\u00bb",
  times: "\u00d7",
  divide: "\u00f7",
  deg: "\u00b0",
  plusmn: "\u00b1",
  frac12: "\u00bd",
  sup2: "\u00b2",
  sup3: "\u00b3",
  micro: "\u00b5",
  para: "\u00b6",
  sect: "\u00a7",
  bull: "\u2022",
  dagger: "\u2020",
  permil: "\u2030",
  euro: "\u20ac",
  pound: "\u00a3",
  yen: "\u00a5",
  cent: "\u00a2",
  alpha: "\u03b1",
  beta: "\u03b2",
  gamma: "\u03b3",
  delta: "\u03b4",
  theta: "\u03b8",
  lambda: "\u03bb",
  mu: "\u03bc",
  pi: "\u03c0",
  sigma: "\u03c3",
  phi: "\u03c6",
  omega: "\u03c9",
  Delta: "\u0394",
  Gamma: "\u0393",
  Omega: "\u03a9",
  Pi: "\u03a0",
  infin: "\u221e",
  ne: "\u2260",
  le: "\u2264",
  ge: "\u2265",
  asymp: "\u2248",
  sum: "\u2211",
  int: "\u222b",
  radic: "\u221a",
  part: "\u2202",
  forall: "\u2200",
  exist: "\u2203",
  empty: "\u2205",
  nabla: "\u2207",
  isin: "\u2208",
  notin: "\u2209",
  prod: "\u220f",
  larr: "\u2190",
  rarr: "\u2192",
  uarr: "\u2191",
  darr: "\u2193",
  harr: "\u2194",
  lArr: "\u21d0",
  rArr: "\u21d2",
  hearts: "\u2665",
  spades: "\u2660",
  clubs: "\u2663",
  diams: "\u2666",
  check: "\u2713",
  cross: "\u2717",
};

const ENTITY_RE =
  /^&(?:#\d{1,7};|#[xX][0-9a-fA-F]{1,6};|[a-zA-Z][a-zA-Z0-9]{1,31};)/;

/** Block-level prefixes that sit before inline content in a source slice. */
const BLOCK_PREFIX_RE =
  /^(?:\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+|\|\s*)){0,4}/;

/** How far past the scan cursor a run may resync to its source location. */
const RESYNC_WINDOW = 32;

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function isAsciiPunct(ch: string): boolean {
  return /[!-/:-@[-`{-~]/.test(ch);
}

function lineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function decodeEntityAt(
  source: string,
  at: number,
): { decoded: string; length: number } | null {
  if (source[at] !== "&") return null;
  const m = ENTITY_RE.exec(source.slice(at, at + 34));
  if (!m) return null;
  let decoded: string;
  if (m[0][1] === "#") {
    const hex = m[0][2] === "x" || m[0][2] === "X";
    const cp = parseInt(m[0].slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff) return null;
    decoded = String.fromCodePoint(cp);
  } else {
    const named = NAMED_ENTITIES[m[0].slice(1, -1)];
    if (named === undefined) return null;
    decoded = named;
  }
  return { decoded, length: m[0].length };
}

interface RawChar {
  ch: string;
  start: number;
  end: number;
  /** Code content: whitespace kept verbatim (the Viewer's <pre> too). */
  code: boolean;
}

interface ElementRange {
  first: number;
  last: number;
}

interface SegmentData {
  chars: RawChar[];
  /** Inline-element bounds as indices into `chars`. */
  elements: ElementRange[];
  /** Source region the segment owns; pair gaps never cross it. */
  segStart: number;
  segEnd: number;
}

interface ScanState {
  cursor: number;
}

/**
 * Locate `content`'s chars at/after the cursor. Escapes, entities and
 * typographer transforms consume their full source form as one visible char
 * (every consumed content char pushes exactly one extent). On a mid-run
 * mismatch the unmatched tail is dropped and the cursor stops there; on a
 * first-char mismatch the run is resynced a short distance forward (block
 * prefixes, checkbox markers). Returns the located chars.
 */
function scanRun(
  content: string,
  source: string,
  state: ScanState,
  code: boolean,
  limit: number = source.length,
): RawChar[] {
  // Match `content`'s chars at/after `start`; every consumed content char
  // pushes exactly one extent. Returns true when the whole run matched.
  const scanFrom = (start: number, out: RawChar[]): boolean => {
    let i = start;
    let j = 0;
    while (j < content.length && i < limit) {
      const c = content[j];
      const at = source[i];

      if (isWhitespace(c)) {
        if (at !== undefined && isWhitespace(at)) {
          out.push({ ch: c, start: i, end: i + 1, code });
          i += 1;
          j += 1;
          continue;
        }
        return false;
      }
      const entity = decodeEntityAt(source, i);
      if (entity && entity.decoded[0] === c) {
        out.push({ ch: c, start: i, end: i + entity.length, code });
        i += entity.length;
        j += 1;
        // Multi-char decodes: the tail maps to a zero-width spot after the
        // entity so extents stay monotonic.
        for (let k = 1; k < entity.decoded.length; k++) {
          if (content[j] !== entity.decoded[k]) return false;
          out.push({ ch: content[j], start: i, end: i, code });
          j += 1;
        }
        continue;
      }
      if (
        at === "\\" &&
        i + 1 < source.length &&
        isAsciiPunct(source[i + 1]) &&
        source[i + 1] === c
      ) {
        out.push({ ch: c, start: i, end: i + 2, code });
        i += 2;
        j += 1;
        continue;
      }
      if (c === at) {
        out.push({ ch: c, start: i, end: i + 1, code });
        i += 1;
        j += 1;
        continue;
      }
      const transform = TRANSFORMS[c];
      if (transform !== undefined && source.startsWith(transform, i)) {
        out.push({ ch: c, start: i, end: i + transform.length, code });
        i += transform.length;
        j += 1;
        continue;
      }
      return false;
    }
    return j === content.length;
  };

  const out: RawChar[] = [];
  scanFrom(state.cursor, out); // partial match keeps its prefix (truncation)
  if (out.length === 0 && content.length > 0) {
    // The run starts after markup (block prefix, checkbox, …): try nearby
    // starts. Trial matching replaces an indexOf probe of the content —
    // which can never find runs whose text differs from the source (smart
    // quotes, escapes, entities rewrite them), silently dropping the run
    // and the matches the user can see in it.
    const max = Math.min(state.cursor + RESYNC_WINDOW, limit);
    for (let at = state.cursor + 1; at < max; at++) {
      const trial: RawChar[] = [];
      if (scanFrom(at, trial)) {
        out.push(...trial);
        break;
      }
    }
  }
  if (out.length > 0) {
    state.cursor = out[out.length - 1].end;
  }
  return out;
}

/** Inline tokens whose text is visible in the rendered output. */
function emitsInline(token: MdToken): boolean {
  return token.type === "text";
}

/** Inline raw-HTML tags that occupy space but show no text. */
const VOID_MEDIA_RE =
  /^<\s*(img|video|audio|iframe|object|embed|picture|svg|canvas|math|input|source|track)\b/i;
const BREAK_TAG_RE = /^<\s*br\b/i;

/** Inline tokens whose delimiters form a markup pair around their content. */
function isPairToken(type: string): boolean {
  return (
    type === "strong_open" ||
    type === "strong_close" ||
    type === "em_open" ||
    type === "em_close" ||
    type === "s_open" ||
    type === "s_close" ||
    type === "mark_open" ||
    type === "mark_close" ||
    type === "link_open" ||
    type === "link_close" ||
    type === "code_inline"
  );
}

function buildInlineSegment(
  token: MdToken,
  source: string,
  starts: number[],
  state: ScanState,
): SegmentData | null {
  const chars: RawChar[] = [];
  const elements: ElementRange[] = [];
  const segStart = token.map
    ? Math.max(state.cursor, starts[token.map[0]] ?? state.cursor)
    : state.cursor;
  // The segment owns its source region: anchor the scan there (never at a
  // stale cursor) and keep resyncs inside it.
  const limit = token.map
    ? (starts[token.map[1]] ?? source.length)
    : source.length;
  state.cursor = segStart;

  const stack: number[] = [];
  const noteChar = (index: number): void => {
    for (const id of stack) {
      const el = elements[id];
      if (el.first < 0) el.first = index;
      el.last = index;
    }
  };
  const emit = (content: string): void => {
    for (const ch of scanRun(content, source, state, false, limit)) {
      noteChar(chars.length);
      chars.push(ch);
    }
  };

  for (const child of token.children ?? []) {
    if (child.type === "image") {
      // Rendered as a picture; alt text is not visible text. Emit a
      // zero-width sentinel so a match must never jump across the image.
      const at = chars.length > 0 ? chars[chars.length - 1].end : state.cursor;
      noteChar(chars.length);
      chars.push({ ch: SEGMENT_BARRIER, start: at, end: at, code: false });
      continue;
    }
    if (isPairToken(child.type)) {
      if (child.type === "code_inline") {
        const id = elements.length;
        elements.push({ first: -1, last: -1 });
        stack.push(id);
        emit(child.content);
        stack.pop();
      } else if (child.type.endsWith("_open")) {
        stack.push(elements.length);
        elements.push({ first: -1, last: -1 });
      } else {
        stack.pop();
      }
      continue;
    }
    if (child.type === "softbreak" || child.type === "hardbreak") {
      // Map the break to its newline: the source gap after it may contain
      // block markup (`> `) that must stay a gap for pair detection.
      const limit = token.map
        ? (starts[token.map[1]] ?? source.length)
        : source.length;
      const nl = source.indexOf("\n", state.cursor);
      if (nl >= 0 && nl < limit) {
        noteChar(chars.length);
        chars.push({ ch: " ", start: nl, end: nl + 1, code: false });
        state.cursor = nl + 1;
      }
      continue;
    }
    if (emitsInline(child)) {
      emit(child.content);
      continue;
    }
    if (child.type === "html_inline") {
      if (VOID_MEDIA_RE.test(child.content)) {
        if (source.startsWith(child.content, state.cursor)) {
          state.cursor += child.content.length;
        }
        const at =
          chars.length > 0 ? chars[chars.length - 1].end : state.cursor;
        noteChar(chars.length);
        chars.push({ ch: SEGMENT_BARRIER, start: at, end: at, code: false });
      } else if (
        BREAK_TAG_RE.test(child.content) &&
        source.startsWith(child.content, state.cursor)
      ) {
        noteChar(chars.length);
        chars.push({
          ch: " ",
          start: state.cursor,
          end: state.cursor + child.content.length,
          code: false,
        });
        state.cursor += child.content.length;
      }
      continue;
    }
    // html_inline, math_inline, extension tokens: not visible text. Their
    // source region simply stays unscanned (a gap) for the next run.
  }

  if (chars.length === 0) return null;
  const segEnd = Math.max(
    chars[chars.length - 1].end,
    token.map
      ? Math.max(segStart, (starts[token.map[1]] ?? source.length + 1) - 1)
      : segStart,
  );
  return {
    chars,
    elements: elements.filter((e) => e.first >= 0),
    segStart,
    segEnd,
  };
}

function buildCodeSegment(
  token: MdToken,
  source: string,
  starts: number[],
  state: ScanState,
  pretty: PrettyMode,
  sourceOnly: boolean,
): SegmentData | null {
  const segStart = token.map
    ? Math.max(state.cursor, starts[token.map[0]] ?? state.cursor)
    : state.cursor;
  const limit = token.map
    ? (starts[token.map[1]] ?? source.length)
    : source.length;
  state.cursor = segStart;
  // A fence's content starts on the line after its opening fence: anchor
  // the scan there, never at the delimiter line. Content that begins with
  // backticks (an example fence showing a nested "```math" fence) would
  // otherwise match the delimiter itself, truncate the run at the first
  // mismatch and leave the block's real text unmapped. Indented code
  // blocks start at their first line and resync past the indent inside
  // `scanRun` as before.
  if (token.type === "fence" && token.map) {
    const contentStart = starts[token.map[0] + 1];
    if (contentStart !== undefined) {
      state.cursor = Math.max(segStart, Math.min(contentStart, limit));
    }
  }
  const scanned = scanRun(token.content, source, state, true, limit);
  // Pretty-symbol display: the visible text of a code fence is the
  // substituted form (`Nat` shows as `ℕ`), and each substituted run collapses
  // to chars carrying the full source extent — so a source match for `Nat`
  // highlights the visible `ℕ` and Replace still rewrites the source.
  const chars =
    pretty !== "off" && token.type === "fence" && !sourceOnly
      ? applyPrettyToChars(
          scanned,
          token.info.trim().split(/\s+/)[0].toLowerCase(),
          pretty,
        )
      : scanned;
  if (chars.length === 0) return null;
  const segEnd = Math.max(
    chars[chars.length - 1].end,
    token.map
      ? Math.max(segStart, (starts[token.map[1]] ?? source.length + 1) - 1)
      : segStart,
  );
  return { chars, elements: [], segStart, segEnd };
}

/** Fence languages the extensions render as generated (non-text) content. */
function defaultIsGeneratedFence(lang: string): boolean {
  return listExtensions().some(
    (ext) =>
      ext.generatedFences?.includes(lang) ||
      (ext.renderFence && ext.triggerLanguages?.includes(lang)),
  );
}

export interface ProjectionOptions {
  /** Fence languages whose content is generated, not visible text. */
  isGeneratedFence?: (lang: string) => boolean;
  /** Pretty-symbol mode for code-fence visible text (default: off). */
  pretty?: PrettyMode;
}

/**
 * The markup gap before a segment's first char may still contain block
 * markers (`# `, `> `, `- `, `| `). Strip them so a pair can never absorb
 * block structure; whatever remains must be one whitespace-free markup run.
 */
function pairableOpen(source: string, gap: SourceSpan): SourceSpan | null {
  const raw = source.slice(gap.start, gap.end);
  const stripped = raw.replace(BLOCK_PREFIX_RE, "");
  if (stripped.length === 0 || /\s/.test(stripped)) return null;
  return { start: gap.start + raw.length - stripped.length, end: gap.end };
}

/** Trailing whitespace is not markup; `](url)` with inner spaces is unsafe. */
function pairableClose(source: string, gap: SourceSpan): SourceSpan | null {
  const raw = source.slice(gap.start, gap.end);
  const m = /^(\S*)\s*$/.exec(raw);
  if (!m || m[1].length === 0) return null;
  return { start: gap.start, end: gap.start + m[1].length };
}

/**
 * Build the projection from a parsed token stream. Pure with respect to app
 * state: the caller supplies the tokens (usually `projectVisible`, which
 * uses the app's markdown-it singleton so the mapping matches what the
 * Viewer renders).
 */
export function buildVisibleProjection(
  source: string,
  tokens: readonly MdToken[],
  options: ProjectionOptions = {},
): VisibleProjection {
  const isGeneratedFence = options.isGeneratedFence ?? defaultIsGeneratedFence;
  const pretty = options.pretty ?? "off";
  const starts = lineStarts(source);
  // Directive-set source flags participate in the projection the same way
  // fence-level `{source}` attrs do. Built once per projection, only when
  // the source can actually contain a directive.
  const directiveMaps = source.includes("<!--")
    ? buildDirectiveMaps(source)
    : null;
  const state: ScanState = { cursor: 0 };
  const text: string[] = [];
  const spans: SourceSpan[] = [];
  const pairs: ProjectionPair[] = [];
  const regions: SourceSpan[] = [];
  let inFootnotes = false;

  const appendSegment = (seg: SegmentData | null): void => {
    if (!seg) return;
    regions.push({ start: seg.segStart, end: seg.segEnd });

    // Collapse whitespace runs in prose (the Viewer collapses them too);
    // code content stays verbatim. Elements track raw indices, so map each
    // raw char to its final index.
    const finals: Array<{ ch: string; span: SourceSpan }> = [];
    const rawToFinal: number[] = [];
    for (const ch of seg.chars) {
      const last = finals[finals.length - 1];
      if (!ch.code && isWhitespace(ch.ch) && last && last.ch === " ") {
        last.span.end = Math.max(last.span.end, ch.end);
        rawToFinal.push(finals.length - 1);
        continue;
      }
      rawToFinal.push(finals.length);
      finals.push({
        ch: isWhitespace(ch.ch) && !ch.code ? " " : ch.ch,
        span: { start: ch.start, end: ch.end },
      });
    }

    for (const el of seg.elements) {
      const first = rawToFinal[el.first];
      const last = rawToFinal[el.last];
      const openGap: SourceSpan = {
        start: first === 0 ? seg.segStart : finals[first - 1].span.end,
        end: finals[first].span.start,
      };
      const closeGap: SourceSpan = {
        start: finals[last].span.end,
        end:
          last === finals.length - 1 ? seg.segEnd : finals[last + 1].span.start,
      };
      const open = pairableOpen(source, openGap);
      const close = pairableClose(source, closeGap);
      if (open && close) pairs.push({ open, close });
    }

    if (spans.length > 0) {
      const prev = spans[spans.length - 1];
      text.push(SEGMENT_BARRIER);
      spans.push({ start: prev.end, end: prev.end });
    }
    for (const f of finals) {
      text.push(f.ch);
      spans.push(f.span);
    }
  };

  for (const token of tokens) {
    if (token.type === "footnote_block_open") {
      inFootnotes = true;
      continue;
    }
    if (token.type === "footnote_block_close") {
      inFootnotes = false;
      continue;
    }
    // Footnote definitions render in a block at the document end; their
    // source locations cannot be mapped back reliably (the renderer strips
    // their maps too), so they are excluded from the projection and match
    // through the literal source pass only.
    if (inFootnotes) continue;

    if (token.type === "inline") {
      appendSegment(buildInlineSegment(token, source, starts, state));
    } else if (token.type === "fence" || token.type === "code_block") {
      const lang = token.info.trim().split(/\s+/)[0].toLowerCase();
      const sourceOnly =
        token.type === "fence" &&
        isSourceOnlyFence(
          token.info,
          directiveMaps && token.map
            ? lookupFenceDirectiveState(directiveMaps, token.info, token.map[0])
            : undefined,
        );
      // `{source}` (or directive-set source) fences render their content as
      // code — visible text, so never "generated".
      if (
        token.type === "fence" &&
        lang &&
        !sourceOnly &&
        isGeneratedFence(lang)
      )
        continue;
      appendSegment(
        buildCodeSegment(token, source, starts, state, pretty, sourceOnly),
      );
    }
  }

  return { text: text.join(""), spans, pairs, regions };
}

/**
 * Build the projection with the app's markdown-it singleton: same parser,
 * plugins and lazy extension loading as the Viewer's render, so "visible"
 * means exactly what the Viewer shows.
 */
export async function projectVisible(
  source: string,
  pretty: PrettyMode = "off",
): Promise<VisibleProjection> {
  const parser = await initMarkdownIt();
  await loadExtensionsForContent(source, parser);
  const tokens = parser.parse(source, {});
  normalizeFootnoteLineMaps(tokens, source);
  return buildVisibleProjection(source, tokens, { pretty });
}
