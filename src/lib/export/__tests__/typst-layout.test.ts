import { describe, expect, it, vi, beforeEach } from "vitest";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import taskLists from "markdown-it-task-lists";
import mark from "markdown-it-mark";
import { generateTypst } from "../typst/generate";
import { directivePlugin } from "../../extensions/directives";
import { layoutPlugin } from "../../extensions/layout/plugin";

// images.ts reads fileState for relative image paths — neutral here.
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));

// Deterministic code highlighting: every span is plain text.
vi.mock("../highlight", () => ({
  HLJS_COLORS: {},
  hljsToSpans: (code: string) => [{ text: code, color: null }],
  highlightToLines: (code: string) =>
    code
      .replace(/\n+$/, "")
      .split("\n")
      .map((line) => (line ? [{ text: line, color: null }] : [])),
}));

// Math rasters are captured, not typeset: record the request shape so the
// §7.5 scale / §7.2 width scoping are directly assertable.
const { renderMathToPng } = vi.hoisted(() => ({
  renderMathToPng: vi.fn(async (opts: Record<string, unknown>) => ({
    png: new Uint8Array([137, 80, 78, 71]),
    // Scaled captures render bigger — keeps the mock honest.
    widthPx: Math.max(1, Math.round(Number(opts.targetFontSize) || 16) * 8),
    heightPx: 32,
  })),
}));
vi.mock("../math-render", () => ({
  renderMathToPng,
  warmMathRasterCache: vi.fn(async () => {}),
}));

// Deterministic diagram SVG (fixed natural size) for width-scoping tests.
vi.mock("$lib/extensions/mermaid/renderer", () => ({
  renderMermaidSvgForTypst: vi.fn(
    async () =>
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160" width="320" height="160"></svg>',
  ),
}));

const md = new MarkdownIt({ html: true })
  .use(footnote)
  .use(taskLists)
  .use(mark)
  .use(directivePlugin)
  .use(layoutPlugin);

const lines = (...rows: string[]) => rows.join("\n");

async function render(src: string): Promise<string> {
  return (await generateTypst(md.parse(src, {}))).main;
}

/** First `image("…", width: Xpt` width in the output, in pt. */
function imageWidths(main: string): number[] {
  return [...main.matchAll(/width: ([\d.]+)pt/g)].map((m) => parseFloat(m[1]));
}

beforeEach(() => {
  renderMathToPng.mockClear();
});

describe("Typst layout export (plan §7.2)", () => {
  it("emits a table with resolved tracks and one cell per |||", async () => {
    const main = await render(
      lines("::: {cols=2}", "left", "|||", "right", ":::"),
    );
    expect(main).toContain("#table(");
    expect(main).toContain("columns: (1fr, 1fr)");
    expect(main).toContain("#" + '"left"');
    expect(main).toContain("#" + '"right"');
    expect((main.match(/table\.cell\(/g) ?? []).length).toBe(2);
  });

  it("emits colspan for span cells and pads partial rows", async () => {
    const spanned = await render(
      lines(
        "::: {cols=2}",
        "||| {span=2}",
        "head",
        "|||",
        "a",
        "|||",
        "b",
        ":::",
      ),
    );
    expect(spanned).toContain("table.cell(colspan: 2, align: start + top)");
    expect((spanned.match(/table\.cell\(/g) ?? []).length).toBe(3);

    const partial = await render(
      lines("::: {cols=2}", "a", "|||", "b", "|||", "c", ":::"),
    );
    expect(partial).toContain(",\n  [],\n)"); // trailing empty pad cell
  });

  it("maps gap to the box model and border to per-cell strokes", async () => {
    const bordered = await render(
      lines("::: {cols=2 gap=20 border}", "a", "|||", "b", ":::"),
    );
    expect(bordered).toContain("inset: 7.50pt"); // gap/2 = 10px per side
    expect(bordered).toContain("stroke: none"); // pinned table base
    expect(
      (bordered.match(/stroke: 0\.75pt \+ rgb\("#808080"\)/g) ?? []).length,
    ).toBe(2); // one per cell — shared edges collapse

    const plain = await render(lines("::: {cols=2}", "a", "|||", "b", ":::"));
    expect(plain).toContain("inset: 6.00pt"); // default gap 16px → 8px/side
    expect(plain).toContain("stroke: none");
    expect(plain).not.toContain("0.75pt");

    const tight = await render(
      lines("::: {cols=2 gap=0}", "a", "|||", "b", ":::"),
    );
    expect(tight).toContain("inset: 0.00pt");
  });

  it("punches holes and draws column bands from resolved cell borders", async () => {
    const hole = await render(
      lines(
        "::: {cols=2 border}",
        "||| {border=false}",
        "a",
        "|||",
        "b",
        ":::",
      ),
    );
    expect((hole.match(/stroke: 0\.75pt/g) ?? []).length).toBe(1);

    const band = await render(
      lines('::: {cols=2 col2="border"}', "a", "|||", "b", ":::"),
    );
    expect((band.match(/stroke: 0\.75pt/g) ?? []).length).toBe(1);
  });

  it("scopes math to the cell width and scales its raster (§7.5)", async () => {
    const math = (tex: string) => lines("```math", tex, "```");
    const main = await render(
      lines(
        "::: {cols=2}",
        "||| {scale=1.5}",
        math("x"),
        "|||",
        math("y"),
        ":::",
      ),
    );
    // Both cells are half the page minus the cell inset (gap per cell);
    // line-breaking width stays unscaled.
    const pageContent = 718.1;
    const calls = renderMathToPng.mock.calls.map((c) => c[0]) as Array<{
      targetFontSize: number;
      layoutWidthPx?: number;
    }>;
    expect(calls).toHaveLength(2);
    expect(calls[0].targetFontSize).toBeCloseTo(24); // 16px body × 1.5
    expect(calls[1].targetFontSize).toBeCloseTo(16);
    for (const call of calls) {
      expect(call.layoutWidthPx).toBeCloseTo(pageContent / 2 - 16, 0);
    }
    // Scaled cells wrap their text in a scaled `#text` base.
    expect(main).toContain("#text(size: 18.00pt)[");
  });

  it("rasterizes display math in natural-width cells at the page upper bound (never 0)", async () => {
    // A natural (`auto`) track makes the cell's width share unknowable up
    // front — §7.2: the page width is the safe upper bound. A zero width
    // used to reach renderMathToPng and crash the PDF export of
    // docs/Layout.md ("invalid layout width 0" — the review runner's
    // 7.16-pdf-layout gate).
    const math = (tex: string) => lines("```math", tex, "```");
    await render(
      lines(
        '::: {cols=3 col2="width=auto"}',
        "a",
        "|||",
        math("x"),
        "|||",
        "c",
        ":::",
      ),
    );
    const pageContent = 718.1;
    const calls = renderMathToPng.mock.calls.map((c) => c[0]) as Array<{
      layoutWidthPx?: number;
      intrinsicDisplay?: unknown;
      hugTag?: boolean;
      compactDisplay?: boolean;
    }>;
    expect(calls).toHaveLength(1);
    expect(calls[0].layoutWidthPx).toBeCloseTo(pageContent, 0);
    expect(calls[0].layoutWidthPx).toBeGreaterThan(0);
    // Natural cells have no known container width: intrinsic capture with
    // hug/static tag placement and compact framing.
    expect(calls[0].intrinsicDisplay).toBe(true);
    expect(calls[0].hugTag).toBe(true);
    expect(calls[0].compactDisplay).toBe(true);
  });

  it("uses the real cell content width (track share minus gap) for math", async () => {
    await render(
      lines(
        "::: {cols=4 border}",
        "```math",
        "\\frac{x^2}{y^2}\\tag{7}",
        "```",
        ":::",
      ),
    );
    const calls = renderMathToPng.mock.calls.map((c) => c[0]) as Array<{
      layoutWidthPx?: number;
      intrinsicDisplay?: unknown;
      compactDisplay?: boolean;
    }>;
    expect(calls).toHaveLength(1);
    expect(calls[0].layoutWidthPx).toBeCloseTo(718.1 / 4 - 16, 1);
    expect(calls[0].intrinsicDisplay).toBe("auto");
    expect(calls[0].compactDisplay).toBe(true);
  });

  it("falls back to the cell align for math, below fence attrs", async () => {
    const main = await render(
      lines('::: {cols=1 col1="align=right"}', "```math", "x", "```", ":::"),
    );
    expect(main).toContain("#align(right, image(");

    const explicit = await render(
      lines(
        '::: {cols=1 col1="align=right"}',
        "```math {align=left}",
        "y",
        "```",
        ":::",
      ),
    );
    expect(explicit).toContain("#align(left, image(");
  });

  it("clamps diagrams to the cell content width", async () => {
    const fence = lines("```mermaid", "graph TD", "```");
    const inCell = await render(
      lines('::: {cols=2 col2="width=40"}', "x", "|||", fence, ":::"),
    );
    const onPage = await render(fence);
    const [cellWidth] = imageWidths(inCell);
    const [pageWidth] = imageWidths(onPage);
    // Natural 320px is page-scaled to 320·718.11/800 = 287.24px, then
    // clamped to the 40% cell content width: 0.4·718.11 − 16 = 271.24px.
    const pagePx = ((210 - 2 * 10) / 25.4) * 96;
    expect(cellWidth).toBeGreaterThan(0);
    expect(pageWidth).toBeCloseTo(((320 * pagePx) / 800) * 0.75, 1);
    expect(cellWidth).toBeCloseTo((0.4 * pagePx - 16) * 0.75, 1);
  });

  it("keeps cols=auto as a shrink-wrapped row with gutters", async () => {
    const main = await render(
      lines("::: {cols=auto align=center gap=12}", "a", "|||", "b", ":::"),
    );
    expect(main).toContain("#align(center, block(width: auto, table(");
    expect(main).toContain("columns: (auto, auto)");
    expect(main).toContain("column-gutter: 9.00pt");
    expect(main).toContain("row-gutter: 9.00pt");
    expect(main).toContain("inset: 0.00pt");
    expect(main).not.toContain("inset: 4.50pt");
    expect(main).toContain("#" + '"a"');
  });

  it("keeps cell padding for bordered cols=auto rows", async () => {
    const main = await render(
      lines("::: {cols=auto border gap=12}", "a", "|||", "b", ":::"),
    );
    expect(main).toContain("#align(left, block(width: auto, table(");
    expect(main).toContain("inset: 4.50pt");
    expect(main).not.toContain("column-gutter:");
  });

  it("applies per-cell vertical and horizontal alignment", async () => {
    const main = await render(
      lines(
        '::: {cols=2 col2="align=right valign=center"}',
        "a",
        "|||",
        "b",
        ":::",
      ),
    );
    expect(main).toContain("table.cell(align: start + top)");
    expect(main).toContain("table.cell(align: end + horizon)");
  });
});
