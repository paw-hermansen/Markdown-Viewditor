/**
 * App-wide find over one document: ONE match list computed from the markdown
 * source, identical in Edit / Split / Viewer (the view only decides where
 * matches are painted). Three passes, merged and deduped:
 *
 * - "text"  — the plain query against the visible projection
 *   (`visible-projection.ts`): what the user reads in the Viewer, matched
 *   across markup (`some words` finds `**some** ~~words~~`). Whitespace is
 *   flexible (runs collapse, like the Viewer's HTML).
 * - "source" — the plain query against the raw source, literal: finds
 *   markdown syntax the rendered text does not show (`**bold**`, `](http`).
 * - "regex" — a regexp against the raw source only (the power-user escape
 *   hatch; `regexp: true` disables the other passes).
 *
 * Each match carries its exact source span (what the query matched) and an
 * expanded "replace" span covering the complete inline elements it touches,
 * so Replace can never leave orphaned `**`/`~~`/link markers — at the cost
 * of consuming that formatting. The replace span is the ONE span the UI
 * shows: the marks in both panes, the Find bar's chip and Replace itself
 * all describe the same region. When the match cuts no markup the two spans
 * coincide and the marking stays exact — including matches in unmodeled
 * markup (fence info strings), where growth would swallow whole lines; it
 * grows only where a precise highlight would mislead.
 *
 * Mapping failures degrade to fewer "text" matches, never to wrong spans:
 * regions the projection could not map are found by the literal pass instead.
 */
import { type SourceSpan, type VisibleProjection } from "./visible-projection";

export type MatchKind = "text" | "source" | "regex";

export interface FindMatch {
  /** Exact source span of the match. */
  from: number;
  to: number;
  /** Source span Replace overwrites (whole inline elements, no orphans). */
  expandFrom: number;
  expandTo: number;
  kind: MatchKind;
  /** 1-based source line of `from` (Viewer block mapping via data-line). */
  line: number;
  /** Projection offsets of the exact match; only for kind "text". */
  pFrom?: number;
  pTo?: number;
  /** Projection offsets of the replace span — what the Viewer paints. */
  expandPFrom?: number;
  expandPTo?: number;
  /** Regex capture groups (exec array), for `$1`-style replacement. */
  captures?: Array<string | undefined>;
}

export interface FindOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regexp?: boolean;
}

export interface FindResult {
  matches: FindMatch[];
  /** Set when `regexp` is on and the query is not a valid pattern. */
  invalidRegex?: string;
}

const KIND_PRIORITY: Record<MatchKind, number> = {
  text: 0,
  source: 1,
  regex: 2,
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[\p{L}\p{N}_]/u.test(ch);
}

function wholeWordOk(hay: string, from: number, to: number): boolean {
  return !isWordChar(hay[from - 1]) && !isWordChar(hay[to]);
}

function lineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function lineOf(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid;
  }
  return lo + 1;
}

interface Candidate {
  from: number;
  to: number;
  kind: MatchKind;
  pFrom?: number;
  pTo?: number;
  captures?: Array<string | undefined>;
}

function projectionSpan(
  projection: VisibleProjection,
  pFrom: number,
  pTo: number,
): SourceSpan {
  return {
    start: projection.spans[pFrom].start,
    end: projection.spans[pTo - 1].end,
  };
}

/**
 * Projection offsets of a source span: the visible text it covers (markup
 * gaps and excluded regions contribute nothing). Spans are tile-aligned, so
 * the mapping is exact; empty when the span shows no text at all.
 */
function projectionSlice(
  projection: VisibleProjection,
  from: number,
  to: number,
): { pFrom: number; pTo: number } | null {
  const spans = projection.spans;
  let pFrom = -1;
  let pTo = -1;
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    if (s.end <= from) continue;
    if (s.start >= to) break;
    if (s.end > s.start && s.start >= from && s.end <= to) {
      if (pFrom < 0) pFrom = i;
      pTo = i + 1;
    }
  }
  return pFrom >= 0 ? { pFrom, pTo } : null;
}

/**
 * Sorted tile boundaries (every extent start/end) for span snapping.
 * Computed once per projection; see `expandSpan`.
 */
export function tileBoundaries(projection: VisibleProjection): number[] {
  const bounds: number[] = [];
  for (const span of projection.spans) {
    bounds.push(span.start, span.end);
  }
  bounds.sort((x, y) => x - y);
  return bounds;
}

function floorBoundary(bounds: number[], value: number): number {
  let lo = 0;
  let hi = bounds.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (bounds[mid] <= value) lo = mid;
    else hi = mid;
  }
  return bounds[lo] <= value ? bounds[lo] : value;
}

function ceilBoundary(bounds: number[], value: number): number {
  let lo = -1;
  let hi = bounds.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (bounds[mid] >= value) hi = mid;
    else lo = mid;
  }
  return bounds[hi] >= value ? bounds[hi] : value;
}

/**
 * Expand a source span to the smallest union of complete inline elements and
 * plain text covering it (contract in the module header): snap outward to
 * source-tile boundaries, then absorb the markup gap of any inline element
 * whose paired gap lies inside the span, to a fixpoint.
 */
export function expandSpan(
  projection: VisibleProjection,
  from: number,
  to: number,
  bounds: number[] = tileBoundaries(projection),
): SourceSpan {
  // A match that shows no visible text and cuts no paired markup sits in
  // unmodeled source — a fence info string, a blank line between segments.
  // There is no element to keep whole, and snapping to tile boundaries
  // would swallow the markup around it (an entire fence line): replace
  // exactly what matched. Matches that touch a pair delimiter (a lone `**`,
  // a link destination) still expand, so a replace can never leave orphaned
  // markers.
  if (
    !projectionSlice(projection, from, to) &&
    !projection.pairs.some(
      (pair) =>
        (from < pair.open.end && pair.open.start < to) ||
        (from < pair.close.end && pair.close.start < to),
    )
  ) {
    return { start: from, end: to };
  }
  let a = floorBoundary(bounds, from);
  let b = ceilBoundary(bounds, to);

  // Clamp to the segment holding the match: a replace must never cross a
  // block boundary, whatever gaps the projection holds (safety net for
  // dropped runs — an unclamped snap once leapt 3000 chars and deleted
  // everything in between). Outside any modeled segment (raw HTML blocks,
  // generated content) there is nothing to reason about: replace exactly
  // what matched.
  const region = projection.regions.find(
    (r) => from >= r.start && from <= r.end,
  );
  if (!region) return { start: from, end: to };
  const clamp = (): void => {
    if (!region) return;
    a = Math.max(a, region.start);
    b = Math.min(b, region.end);
  };
  clamp();

  for (;;) {
    let changed = false;
    for (const pair of projection.pairs) {
      const openIn = pair.open.start >= a && pair.open.end <= b;
      const closeIn = pair.close.start >= a && pair.close.end <= b;
      if (openIn === closeIn) continue;
      const outside = openIn ? pair.close : pair.open;
      if (outside.start < a) {
        a = outside.start;
        changed = true;
      }
      if (outside.end > b) {
        b = outside.end;
        changed = true;
      }
    }
    if (!changed) break;
  }

  clamp();
  return { start: a, end: b };
}

function overlapsAny(kept: Candidate[], c: Candidate): boolean {
  // kept is sorted by `from`; candidates are few (per document).
  return kept.some((k) => c.from < k.to && k.from < c.to);
}

/**
 * Expand a replacement template against a regex match's captures: `$&` is
 * the whole match, `$1`–`$9` capture groups (an unmatched group becomes
 * empty), `$$` a literal `$`. Without captures the template is returned
 * unchanged. Replace spans come from `expandSpan`, so the template is
 * written over the whole span.
 */
export function expandReplacement(
  template: string,
  captures?: Array<string | undefined>,
): string {
  if (!captures) return template;
  return template.replace(/\$(\$|&|\d)/g, (whole, ref: string) => {
    if (ref === "$") return "$";
    if (ref === "&") return captures[0] ?? "";
    const index = Number(ref);
    if (index >= captures.length) return whole;
    return captures[index] ?? "";
  });
}

/**
 * Find every match of `query` in `source`. `projection` is optional but
 * required for "text" matches and for expand-span semantics; callers that
 * need consistent results across view modes must pass one (see
 * `projectVisible`).
 */
export function findMatches(
  source: string,
  projection: VisibleProjection | null,
  query: string,
  options: FindOptions = {},
): FindResult {
  const { caseSensitive = false, wholeWord = false, regexp = false } = options;
  if (query.length === 0) return { matches: [] };

  const candidates: Candidate[] = [];

  if (regexp) {
    let re: RegExp;
    try {
      re = new RegExp(query, caseSensitive ? "gm" : "gim");
    } catch (error) {
      return {
        matches: [],
        invalidRegex: error instanceof Error ? error.message : String(error),
      };
    }
    for (const m of source.matchAll(re)) {
      const from = m.index ?? 0;
      const to = from + m[0].length;
      if (to === from) continue; // zero-length: nothing to show or replace
      if (wholeWord && !wholeWordOk(source, from, to)) continue;
      candidates.push({ from, to, kind: "regex", captures: [...m] });
    }
  } else {
    if (projection) {
      // "What you see" pass: whitespace runs collapse in the projection, so
      // the query is normalized the same way before matching.
      const hay = projection.text;
      const textQuery = query.replace(/\s+/g, " ");
      const re = new RegExp(
        escapeRegExp(textQuery),
        caseSensitive ? "g" : "gi",
      );
      for (const m of hay.matchAll(re)) {
        const pFrom = m.index ?? 0;
        const pTo = pFrom + m[0].length;
        if (wholeWord && !wholeWordOk(hay, pFrom, pTo)) continue;
        const span = projectionSpan(projection, pFrom, pTo);
        candidates.push({
          from: span.start,
          to: span.end,
          kind: "text",
          pFrom,
          pTo,
        });
      }
    }
    // Literal source pass: markdown syntax the Viewer cannot show.
    const re = new RegExp(escapeRegExp(query), caseSensitive ? "g" : "gi");
    for (const m of source.matchAll(re)) {
      const from = m.index ?? 0;
      const to = from + m[0].length;
      if (wholeWord && !wholeWordOk(source, from, to)) continue;
      candidates.push({ from, to, kind: "source" });
    }
  }

  // Dedup: "text" wins over "source" wins over "regex"; identical or
  // overlapping spans collapse to the higher-priority kind. Results stay in
  // source order.
  candidates.sort(
    (x, y) =>
      KIND_PRIORITY[x.kind] - KIND_PRIORITY[y.kind] ||
      x.from - y.from ||
      x.to - y.to,
  );
  const kept: Candidate[] = [];
  for (const c of candidates) {
    if (overlapsAny(kept, c)) continue;
    kept.push(c);
  }
  kept.sort((x, y) => x.from - y.from || x.to - y.to);

  const starts = lineStarts(source);
  const bounds = projection ? tileBoundaries(projection) : null;
  const matches: FindMatch[] = kept.map((c) => {
    const span =
      projection && bounds
        ? expandSpan(projection, c.from, c.to, bounds)
        : { start: c.from, end: c.to };
    const slice = projection
      ? projectionSlice(projection, span.start, span.end)
      : null;
    return {
      from: c.from,
      to: c.to,
      expandFrom: span.start,
      expandTo: span.end,
      kind: c.kind,
      line: lineOf(starts, c.from),
      ...(c.pFrom !== undefined ? { pFrom: c.pFrom, pTo: c.pTo } : {}),
      ...(slice ? { expandPFrom: slice.pFrom, expandPTo: slice.pTo } : {}),
      ...(c.captures ? { captures: c.captures } : {}),
    };
  });

  return { matches };
}
