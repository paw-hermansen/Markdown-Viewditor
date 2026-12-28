import { describe, expect, it } from "vitest";
import {
  columnWidths,
  layoutColumnWidthsPx,
  measureCell,
  type CellMeasure,
  type TextRun,
  type WidthMetrics,
} from "../table-widths";

const metrics: WidthMetrics = { textPx: 16, chromePx: 14.33 };
const ident = (text: string): TextRun => ({ text, mono: true, atomic: true });

describe("measureCell", () => {
  it("adds the cell chrome to both measures", () => {
    expect(measureCell([], { textPx: 16, chromePx: 20 })).toEqual({
      min: 20,
      pref: 20,
    });
  });

  it("takes min from the widest unbreakable run and pref from the line", () => {
    const wide = measureCell([{ text: "aaaa bbbb cc" }], metrics);
    const word = measureCell([{ text: "bbbb" }], metrics);
    const whole = measureCell([{ text: "aaaa bbbb cc" }], metrics);
    expect(wide.min).toBeCloseTo(word.min);
    expect(wide.pref).toBeCloseTo(whole.pref);
    expect(wide.min).toBeLessThan(wide.pref);
  });

  it("measures monospace runs wider per character than prose", () => {
    const mono = measureCell([ident("iiiiii")], metrics);
    const prose = measureCell([{ text: "iiiiii" }], metrics);
    expect(mono.min).toBeGreaterThan(prose.min);
  });

  it("treats atomic runs as one unbreakable unit", () => {
    const run = measureCell([{ text: "aa bb", atomic: true }], metrics);
    const whole = measureCell([{ text: "aa bb" }], metrics);
    expect(run.min).toBeCloseTo(run.pref);
    expect(run.min).toBeCloseTo(whole.pref);
  });
});

describe("columnWidths", () => {
  it("grows columns toward their max-content between the sizing-guesses", () => {
    // Σmin = 20, Σpref = 110, W = 60: t = 4/9 of the way to max-content.
    const widths = columnWidths(
      [
        { min: 10, pref: 100 },
        { min: 10, pref: 10 },
      ],
      60,
    );
    expect(widths[0]).toBeCloseTo(50);
    expect(widths[1]).toBeCloseTo(10);
  });

  it("distributes excess in proportion to max-content above GRIDMAX", () => {
    const widths = columnWidths(
      [
        { min: 10, pref: 10 },
        { min: 20, pref: 20 },
      ],
      60,
    );
    expect(widths[0]).toBeCloseTo(20);
    expect(widths[1]).toBeCloseTo(40);
  });

  it("shrinks proportionally to min-content when the table cannot fit", () => {
    // Deviation from §3.9.1 (see module docs): a page is a hard bound.
    const widths = columnWidths(
      [
        { min: 30, pref: 30 },
        { min: 10, pref: 10 },
      ],
      20,
    );
    expect(widths[0]).toBeCloseTo(15);
    expect(widths[1]).toBeCloseTo(5);
  });

  it("subtracts the undistributable space before distributing", () => {
    const widths = columnWidths(
      [
        { min: 10, pref: 100 },
        { min: 10, pref: 10 },
      ],
      70,
      10,
    );
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(60);
    expect(widths[0]).toBeCloseTo(50);
    expect(widths[1]).toBeCloseTo(10);
  });

  it("gives equal columns equal widths", () => {
    const widths = columnWidths(
      [
        { min: 17, pref: 23 },
        { min: 17, pref: 23 },
      ],
      718,
    );
    expect(widths[0]).toBeCloseTo(widths[1]);
  });

  it("never squeezes a column below its min-content when the table fits", () => {
    // The docs/Smiles.md "All Settable Attributes" table — the bug this
    // model exists for (identifiers bleeding into the next column).
    const measures: CellMeasure[] = [
      [ident("explicitHydrogens")],
      [{ text: "boolean" }],
      [ident("default")],
      [ident("auto"), { text: ", " }, ident("gruvbox-dark")],
      [
        { text: "Scale down to the viewer width (" },
        ident("false"),
        { text: " keeps the scaled size, scrollable)" },
      ],
    ].map((runs) => measureCell(runs as TextRun[], metrics));
    const sumMin = measures.reduce((n, m) => n + m.min, 0);
    expect(sumMin).toBeLessThan(718.11); // the fixture fits the page
    const widths = columnWidths(measures, 718.11);
    widths.forEach((w, i) => {
      expect(w).toBeGreaterThanOrEqual(measures[i].min);
    });
    // External check: `explicitHydrogens` (17 chars) at the real
    // DejaVu Sans Mono advance (0.602em) of a 16px body.
    expect(widths[0]).toBeGreaterThanOrEqual(17 * 0.602 * 16);
  });
});

describe("layoutColumnWidthsPx", () => {
  it("caps an all-natural grid to the page width proportionally", () => {
    const widths = layoutColumnWidthsPx(
      [{ weight: null }, { weight: null }, { weight: null }],
      [
        { min: 100, pref: 400 },
        { min: 100, pref: 400 },
        { min: 100, pref: 100 },
      ],
      600,
    );
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(600);
    expect(widths[0]).toBeCloseTo(widths[1]);
    expect(widths[2]).toBeLessThan(widths[0]);
  });

  it("keeps every weighted column positive when natural tracks are wide", () => {
    const widths = layoutColumnWidthsPx(
      [{ weight: 30 }, { weight: null }, { weight: 70 }],
      [
        { min: 0, pref: 0 },
        { min: 0, pref: 590 },
        { min: 0, pref: 0 },
      ],
      600,
    );
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(600);
    expect(widths[0]).toBeGreaterThan(0);
    expect(widths[2]).toBeGreaterThan(0);
  });

  it("never returns a zero-width natural column", () => {
    const widths = layoutColumnWidthsPx(
      [{ weight: null }, { weight: null }],
      [
        { min: 0, pref: 0 },
        { min: 0, pref: 0 },
      ],
      600,
    );
    widths.forEach((w) => expect(w).toBeGreaterThanOrEqual(1));
  });
});
