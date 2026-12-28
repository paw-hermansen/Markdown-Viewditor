/**
 * Table column widths — the CSS auto-table sizing model, implemented
 * once for the Typst (PDF) and DOCX exporters.
 *
 * This is a TS implementation of css-tables-3 §3.8 "Computing table
 * measures" and §3.9 "Available Width Distribution", restricted to
 * *auto* columns (every markdown-it table column: GFM tables cannot
 * carry `width`/`<col>` constraints, so the spec's percent/pixel column
 * rules never apply). The exporters are the auto algorithm itself: they
 * compute the used widths here and emit them as fixed tracks (DOCX
 * `w:tblLayout fixed`, Typst `fr` weights).
 *
 * Per column (§3.8.3, aggregation over cells is a max):
 *
 * - `min`  — outer min-content width (§3.8.2): the widest unbreakable
 *   run of the cell (CSS text min-content) plus the cell's intrinsic
 *   offsets (horizontal padding + borders, `chromePx`).
 * - `pref` — outer max-content width: the unwrapped line width plus the
 *   same chrome.
 *
 * Distribution (`columnWidths`) follows the §3.9.3 sizing-guesses:
 *
 * - `W ≤ Σmin` — the spec widens the table past its container instead
 *   (§3.9.1 used width ≥ GRIDMIN). A page is a hard bound, so this is
 *   the one deliberate deviation: columns shrink proportionally to
 *   their min-contents (what the viewer shows clipped/overflowing).
 * - `Σmin < W < Σpref` — the linear combination of the min-content and
 *   max-content sizing-guesses: columns grow toward their max-content
 *   in proportion to their remaining demand.
 * - `W ≥ Σpref` — excess distributed in proportion to max-content
 *   (§3.9.3.2).
 *
 * All three branches keep `width_i ≥ min_i` whenever `W ≥ Σmin`, which
 * is the no-overlap guarantee (long identifiers never bleed into the
 * next column).
 *
 * Text widths are estimates: character advances are generous upper
 * bounds per character class (proportional text) or per character
 * (monospace), in em of the exporter's body text size. Overshooting is
 * safe (a slightly wider column); undershooting would re-open the
 * overlap bug, so the constants bias high. Non-Latin scripts (CJK) can
 * exceed the estimates.
 */

/** One measured text run inside a table cell. */
export interface TextRun {
  text: string;
  /** Monospace run (uniform advance; measured at `monoAdvanceEm`). */
  mono?: boolean;
  /**
   * The whole run is one unbreakable unit (no in-run break
   * opportunities). Set for inline code in the Typst output, where the
   * theme preamble wraps `raw` in a `box()`. Word wraps code runs at
   * spaces, so the DOCX exporter leaves this off.
   */
  atomic?: boolean;
}

/** Measurement environment (per exporter). */
export interface WidthMetrics {
  /** Body text size in px — the em base for run widths. */
  textPx: number;
  /** Horizontal cell chrome (padding + borders, both sides), px. */
  chromePx: number;
  /** Monospace advance in em of `textPx` (default 0.62). */
  monoAdvanceEm?: number;
}

/** Per-column measures (§3.8.3), px. */
export interface CellMeasure {
  min: number;
  pref: number;
}

const DEFAULT_MONO_ADVANCE_EM = 0.62;

/**
 * Average character advances in em — upper bounds per class, tuned for
 * wide sans faces (e.g. DejaVu Sans, where `m` is 0.97em and `a` is
 * 0.61em) so narrower fonts (Calibri, Helvetica) only overshoot.
 */
const ADVANCE = {
  /** `i l j t f r` and punctuation/brackets. */
  narrow: 0.45,
  /** `m w M W @ % &` and em dashes. */
  wide: 1.12,
  /** Remaining uppercase. */
  upper: 0.78,
  /** Lowercase, digits and anything unclassified. */
  default: 0.66,
  space: 0.35,
};

function charAdvanceEm(ch: string): number {
  if (/\s/.test(ch)) return ADVANCE.space;
  if ("iljtfriIl.,;:'\"!|()[]{}".includes(ch)) return ADVANCE.narrow;
  if ("mwMW@%&\u2013\u2014\u2026".includes(ch)) return ADVANCE.wide;
  if (ch >= "A" && ch <= "Z") return ADVANCE.upper;
  return ADVANCE.default;
}

/** Estimated natural width of a proportional run, em. */
function textWidthEm(text: string): number {
  let em = 0;
  for (const ch of text) em += charAdvanceEm(ch);
  return em;
}

/**
 * Outer min-content and max-content widths of one cell (§3.8.2):
 * content measures adjusted by the cell intrinsic offsets (`chromePx`).
 */
export function measureCell(
  runs: TextRun[],
  metrics: WidthMetrics,
): CellMeasure {
  const monoEm = metrics.monoAdvanceEm ?? DEFAULT_MONO_ADVANCE_EM;
  const runEm = (run: TextRun, text: string): number =>
    (run.mono ? text.length * monoEm : textWidthEm(text)) * metrics.textPx;
  let natural = 0;
  let widest = 0;
  for (const run of runs) {
    const width = runEm(run, run.text);
    natural += width;
    if (run.atomic) {
      widest = Math.max(widest, width);
    } else {
      for (const word of run.text.split(/\s+/)) {
        if (word) widest = Math.max(widest, runEm(run, word));
      }
    }
  }
  return { min: widest + metrics.chromePx, pref: natural + metrics.chromePx };
}

/**
 * Used widths for the columns, summing to `widthPx − undistributablePx`
 * (§3.8.1's undistributable space is 0 for both exporters — collapsed
 * borders, no gutter). See the module docs for the three branches.
 */
export function columnWidths(
  measures: CellMeasure[],
  widthPx: number,
  undistributablePx = 0,
): number[] {
  const n = measures.length;
  if (n === 0) return [];
  const mins = measures.map((m) => Math.max(0, m.min));
  const prefs = measures.map((m, i) => Math.max(mins[i], m.pref));
  const assignable = Math.max(0, widthPx - undistributablePx);
  const sumMin = mins.reduce((a, b) => a + b, 0);
  const sumPref = prefs.reduce((a, b) => a + b, 0);
  const equalShare = () => measures.map(() => assignable / n);

  // Below GRIDMIN: shrink proportionally (deviation, see module docs).
  if (assignable <= sumMin) {
    return sumMin > 0
      ? mins.map((w) => (w * assignable) / sumMin)
      : equalShare();
  }
  // Between the min-content and max-content sizing-guesses: linear
  // combination of the two (§3.9.3).
  if (assignable < sumPref && sumPref > sumMin) {
    const t = (assignable - sumMin) / (sumPref - sumMin);
    return mins.map((w, i) => w + t * (prefs[i] - w));
  }
  // GRIDMAX passed: excess in proportion to max-content (§3.9.3.2).
  const excess = assignable - sumPref;
  return sumPref > 0
    ? prefs.map((w) => w + (excess * w) / sumPref)
    : equalShare();
}

/** Minimal token shape for {@link textRunsFromTokens} (markdown-it tokens). */
interface MeasurableToken {
  type?: string;
  content?: string;
  children?: MeasurableToken[] | null;
}

/**
 * Text runs for the width model from a block token tree (layout cells
 * hold full block content, not just one inline): plain text, inline code
 * (mono), and soft/hard breaks as spaces. Unknown content (math, images)
 * contributes no width — the chrome floor covers it.
 */
export function textRunsFromTokens(tokens: MeasurableToken[]): TextRun[] {
  const runs: TextRun[] = [];
  const walk = (items: MeasurableToken[]): void => {
    for (const token of items) {
      if (token.type === "text" && token.content) {
        runs.push({ text: token.content });
      } else if (token.type === "code_inline" && token.content) {
        runs.push({ text: token.content, mono: true });
      } else if (token.type === "softbreak" || token.type === "hardbreak") {
        runs.push({ text: " " });
      } else if (token.children?.length) {
        walk(token.children);
      }
    }
  };
  walk(tokens);
  return runs;
}

/**
 * Column widths (px) for a resolved layout grid (plan §4.2/§7.3):
 * tracks with a weight share the page width proportionally; natural
 * (`auto`) tracks take their measured preference and the weighted tracks
 * split what remains. All-natural grids keep their content widths (the
 * table then shrinks below the page — `cols=auto`'s tight flow).
 */
export function layoutColumnWidthsPx(
  columns: Array<{ weight: number | null }>,
  measures: CellMeasure[],
  pageWidthPx: number,
): number[] {
  const weights = columns.map((c) => c.weight);
  const weightTotal = weights.reduce<number>((s, w) => s + (w ?? 0), 0);
  const autoIndexes = weights
    .map((w, i) => (w === null ? i : -1))
    .filter((i) => i >= 0);
  const weightedIndexes = weights
    .map((w, i) => (w !== null ? i : -1))
    .filter((i) => i >= 0);

  if (autoIndexes.length === 0) {
    const total = weightTotal > 0 ? weightTotal : 1;
    return weights.map((w) => (pageWidthPx * (w ?? 0)) / total);
  }

  const natural = autoIndexes.map((i) => {
    const measure = measures[i] ?? { min: 0, pref: 0 };
    return Math.max(measure.pref, measure.min);
  });

  // All-natural grids shrink-wrap their content, but never past the page.
  // Scale proportionally when the natural sum overflows; keep every track
  // at least 1px so downstream math/frame sizing never receives a zero.
  if (weightedIndexes.length === 0) {
    const total = natural.reduce((a, b) => a + b, 0);
    if (total <= 0) {
      const equal = pageWidthPx / Math.max(1, autoIndexes.length);
      return weights.map(() => Math.max(1, equal));
    }
    const scale = total > pageWidthPx ? pageWidthPx / total : 1;
    const widths = new Array<number>(weights.length).fill(0);
    autoIndexes.forEach((index, k) => {
      widths[index] = Math.max(1, natural[k] * scale);
    });
    return widths;
  }

  // Mixed grids: reserve one pixel for every weighted track, give the
  // natural tracks their intrinsic width up to the remaining budget, then
  // split what remains by weight.
  const reserve = Math.min(pageWidthPx, weightedIndexes.length);
  const autoBudget = Math.max(0, pageWidthPx - reserve);
  const naturalTotal = natural.reduce((a, b) => a + b, 0);
  const autoScale =
    naturalTotal > autoBudget && naturalTotal > 0
      ? autoBudget / naturalTotal
      : 1;
  const widths = new Array<number>(weights.length).fill(0);
  autoIndexes.forEach((index, k) => {
    widths[index] = Math.max(1, natural[k] * autoScale);
  });
  const used = autoIndexes.reduce((sum, index) => sum + widths[index], 0);
  const remaining = Math.max(pageWidthPx - used, 0);
  for (const index of weightedIndexes) {
    const weight = weights[index] as number;
    widths[index] = Math.max(
      1,
      weightTotal > 0
        ? (remaining * weight) / weightTotal
        : remaining / Math.max(1, weightedIndexes.length),
    );
  }
  return widths;
}
