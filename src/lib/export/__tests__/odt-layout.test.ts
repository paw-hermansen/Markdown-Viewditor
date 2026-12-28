import { describe, expect, it, vi } from "vitest";
import { exportToZip, zipText } from "./odt-harness";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("highlight.js", () => ({
  default: {
    highlight: vi.fn((code: string) => ({ value: code })),
    highlightAuto: vi.fn((code: string) => ({ value: code })),
  },
}));

const lines = (...rows: string[]) => rows.join("\n");

// Deterministic diagram SVG (fixed natural size) for width-scoping tests.
vi.mock("$lib/extensions/mermaid/renderer", () => ({
  renderMermaidSvgForExport: vi.fn(
    async () =>
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160" width="320" height="160"></svg>',
  ),
}));

async function contentXml(src: string): Promise<string> {
  return zipText(
    await exportToZip(src, { plugins: ["layout"] }),
    "content.xml",
  );
}

/** Frame widths (`svg:width="Xin"`) in document order. */
function frameWidths(xml: string): number[] {
  return [...xml.matchAll(/svg:width="([\d.]+)in"/g)].map((m) =>
    parseFloat(m[1]),
  );
}

describe("ODT layout export (plan §7.3)", () => {
  it("emits a layout table with resolved columns and cells", async () => {
    const xml = await contentXml(
      lines("::: {cols=2}", "left", "|||", "right", ":::"),
    );
    expect(xml).toContain(
      '<table:table table:name="Layout0" table:style-name="LayoutTable_0">',
    );
    expect(xml).toContain(
      '<table:table-column table:style-name="LayoutCol_0_0"/>',
    );
    expect(xml).toContain(
      '<table:table-column table:style-name="LayoutCol_0_1"/>',
    );
    expect(xml).toContain('style:name="LayoutTable_0" style:family="table"');
    expect(xml).toContain(
      'style:name="LayoutCol_0_1" style:family="table-column"',
    );
    expect(xml).toContain("left");
    expect(xml).toContain("right");
  });

  it("emits colspan and covered cells for span cells", async () => {
    const xml = await contentXml(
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
    expect(xml).toContain('table:number-columns-spanned="2"');
    expect(xml).toContain("<table:covered-table-cell/>");
  });

  it("pads partial rows to the full column count", async () => {
    const xml = await contentXml(
      lines("::: {cols=2}", "a", "|||", "b", "|||", "c", ":::"),
    );
    expect((xml.match(/<table:table-cell/g) ?? []).length).toBe(4);
    // The pad cell is an explicit empty body paragraph (ODF requirement).
    expect(xml).toContain('<text:p text:style-name="Text_20_body"/>');
  });

  it("maps gap to cell padding and border to collapsed cell strokes", async () => {
    const bordered = await contentXml(
      lines("::: {cols=2 gap=16 border}", "a", "|||", "b", ":::"),
    );
    expect(bordered).toContain('fo:padding="0.0833in"');
    expect(bordered).toContain('table:border-model="collapsing"');
    expect(
      (bordered.match(/fo:border="0\.5pt solid #d1d9e0"/g) ?? []).length,
    ).toBe(2); // one per cell — shared edges collapse to single lines

    const plain = await contentXml(
      lines("::: {cols=2}", "a", "|||", "b", ":::"),
    );
    expect(plain).toContain('fo:border="none"');
  });

  it("punches holes and draws column bands from resolved cell borders", async () => {
    const hole = await contentXml(
      lines(
        "::: {cols=2 border}",
        "||| {border=false}",
        "a",
        "|||",
        "b",
        ":::",
      ),
    );
    expect(hole).toContain('fo:border="none"');
    expect((hole.match(/fo:border="0\.5pt solid #d1d9e0"/g) ?? []).length).toBe(
      1,
    );

    const band = await contentXml(
      lines('::: {cols=2 col2="border"}', "a", "|||", "b", ":::"),
    );
    expect((band.match(/fo:border="0\.5pt solid #d1d9e0"/g) ?? []).length).toBe(
      1,
    );
  });

  it("maps valign to cell vertical alignment", async () => {
    const xml = await contentXml(
      lines('::: {cols=2 col2="valign=center"}', "a", "|||", "b", ":::"),
    );
    expect(xml).toContain('style:vertical-align="middle"');
  });

  it("scales and aligns cell text via a deduped paragraph variant", async () => {
    const xml = await contentXml(
      lines(
        '::: {cols=1 col1="align=right"}',
        "||| {scale=1.5}",
        "hello",
        ":::",
      ),
    );
    expect(xml).toContain(
      '<style:style style:name="Text_20_body_Right_S150" style:family="paragraph" style:parent-style-name="Text_20_body">' +
        '<style:paragraph-properties fo:text-align="right"/>' +
        '<style:text-properties fo:font-size="150%"/></style:style>',
    );
  });

  it("uses an align-only variant without a size override", async () => {
    const xml = await contentXml(
      lines('::: {cols=1 col1="align=center"}', "hello", ":::"),
    );
    expect(xml).toContain(
      '<style:style style:name="Text_20_body_Center" style:family="paragraph" style:parent-style-name="Text_20_body">' +
        '<style:paragraph-properties fo:text-align="center"/></style:style>',
    );
  });

  it("clamps diagrams to the cell content width", async () => {
    const fence = lines("```mermaid", "graph TD", "```");
    const inCell = await contentXml(
      lines('::: {cols=2 col2="width=40"}', "x", "|||", fence, ":::"),
    );
    const onPage = await contentXml(fence);
    const [cellWidth] = frameWidths(inCell);
    const [pageWidth] = frameWidths(onPage);
    expect(cellWidth).toBeGreaterThan(0);
    // Natural 320px is page-scaled to 320·600/800 = 240px, then clamped to
    // the 40% cell content width: 0.4·600 − 16 = 224px.
    expect(cellWidth * 96).toBeCloseTo(224, 0);
    expect(pageWidth * 96).toBeCloseTo(240, 0);
  });
});
