import { describe, expect, it, vi } from "vitest";
import { exportToZip, zipText } from "./docx-harness";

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

async function docXml(src: string): Promise<string> {
  return zipText(
    await exportToZip(src, { plugins: ["layout"] }),
    "word/document.xml",
  );
}

async function stylesXml(src: string): Promise<string> {
  return zipText(
    await exportToZip(src, { plugins: ["layout"] }),
    "word/styles.xml",
  );
}

/** `w:gridCol` widths in document order. */
function gridCols(xml: string): number[] {
  return [...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) =>
    parseInt(m[1], 10),
  );
}

describe("DOCX layout export (plan §7.4)", () => {
  it("emits a w:tbl with DXA widths summing exactly to the table width", async () => {
    const xml = await docXml(
      lines('::: {cols=2 col2="width=40"}', "a", "|||", "b", ":::"),
    );
    expect(xml).toContain('<w:tblW w:w="9638" w:type="dxa"/>');
    expect(xml).toContain('<w:tblLayout w:type="fixed"/>');
    expect(xml).toContain(
      '<w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/>',
    );
    const cols = gridCols(xml);
    expect(cols).toHaveLength(2);
    expect(cols.reduce((a, b) => a + b, 0)).toBe(9638);
  });

  it("emits explicit gap-based cell margins", async () => {
    const xml = await docXml(
      lines("::: {cols=2 gap=16}", "a", "|||", "b", ":::"),
    );
    expect(xml).toContain(
      '<w:tblCellMar><w:top w:w="120" w:type="dxa"/><w:left w:w="120" w:type="dxa"/>' +
        '<w:bottom w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar>',
    );
  });

  it("emits borderless tables by default and single borders on request", async () => {
    const plain = await docXml(lines("::: {cols=2}", "a", "|||", "b", ":::"));
    expect(plain).toContain(
      '<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>',
    );
    expect(plain).not.toContain("<w:tcBorders>"); // cells match the default

    const bordered = await docXml(
      lines("::: {cols=2 border}", "a", "|||", "b", ":::"),
    );
    expect(bordered).toContain(
      '<w:top w:val="single" w:sz="4" w:space="0" w:color="D1D9E0"/>',
    );
    expect(bordered).not.toContain("<w:tcBorders>"); // cells match the default
  });

  it("overrides per-cell borders: emphasis boxes and holes", async () => {
    const hole = await docXml(
      lines(
        "::: {cols=2 border}",
        "||| {border=false}",
        "a",
        "|||",
        "b",
        ":::",
      ),
    );
    expect(hole).toContain("<w:tcBorders>");
    expect(hole).toContain(
      '<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>',
    );

    const emphasis = await docXml(
      lines("::: {cols=2}", "||| {border}", "a", "|||", "b", ":::"),
    );
    expect(emphasis).toContain("<w:tcBorders>");
    expect(
      (
        emphasis.match(
          /<w:top w:val="single" w:sz="4" w:space="0" w:color="D1D9E0"\/>/g,
        ) ?? []
      ).length,
    ).toBe(1); // the emphasis cell only
  });

  it("emits gridSpan and vAlign for span/valign cells", async () => {
    const xml = await docXml(
      lines(
        '::: {cols=2 col2="valign=center"}',
        "||| {span=2}",
        "head",
        "|||",
        "a",
        "|||",
        "b",
        ":::",
      ),
    );
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml).toContain('<w:vAlign w:val="center"/>');
  });

  it("pads partial rows with empty cells ending in w:p", async () => {
    const xml = await docXml(
      lines("::: {cols=2}", "a", "|||", "b", "|||", "c", ":::"),
    );
    expect((xml.match(/<w:tc>/g) ?? []).length).toBe(4);
    expect(xml).toContain("</w:tcPr><w:p/></w:tc>");
  });

  it("scales and aligns cell text via a styles.xml variant", async () => {
    const src = lines(
      '::: {cols=1 col1="align=right"}',
      "||| {scale=1.5}",
      "hello",
      ":::",
    );
    const styles = await stylesXml(src);
    expect(styles).toContain(
      '<w:style w:type="paragraph" w:styleId="Normal_Right_S150">',
    );
    expect(styles).toContain('<w:basedOn w:val="Normal"/>');
    expect(styles).toContain('<w:jc w:val="right"/>');
    // 22 half-points × 1.5 (§7.5 quantization: half-points).
    expect(styles).toContain('<w:sz w:val="33"/><w:szCs w:val="33"/>');

    const doc = await docXml(src);
    expect(doc).toContain('<w:pStyle w:val="Normal_Right_S150"/>');
  });

  it("uses an align-only variant without a size override", async () => {
    const styles = await stylesXml(
      lines('::: {cols=1 col1="align=center"}', "hello", ":::"),
    );
    expect(styles).toContain(
      '<w:style w:type="paragraph" w:styleId="Normal_Center">' +
        '<w:name w:val="Normal_Center"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
        '<w:pPr><w:jc w:val="center"/></w:pPr></w:style>',
    );
  });

  it("separates consecutive layout tables so Word does not merge them", async () => {
    const xml = await docXml(
      lines(
        '::: {cols=2 col1="width=30" col2="width=70"}',
        "a",
        "|||",
        "b",
        ":::",
        "",
        "::: {cols=3}",
        "x",
        "|||",
        "y",
        "|||",
        "z",
        ":::",
      ),
    );
    expect((xml.match(/<w:tbl>/g) ?? []).length).toBe(2);
    expect(xml).toMatch(/<\/w:tbl>\s*<w:p\/>\s*<w:tbl>/);
    const tables = xml.split("<w:tbl>").slice(1);
    expect(gridCols(`<w:tbl>${tables[0]}`)).toHaveLength(2);
    expect(gridCols(`<w:tbl>${tables[1]}`)).toHaveLength(3);
  });

  it("clamps diagrams to the cell content width", async () => {
    const fence = lines("```mermaid", "graph TD", "```");
    const inCell = await docXml(
      lines('::: {cols=2 col2="width=40"}', "x", "|||", fence, ":::"),
    );
    const onPage = await docXml(fence);
    const cellExt = [...inCell.matchAll(/<wp:extent cx="(\d+)" cy="\d+"/g)].map(
      (m) => parseInt(m[1], 10),
    )[0];
    const pageExt = [...onPage.matchAll(/<wp:extent cx="(\d+)" cy="\d+"/g)].map(
      (m) => parseInt(m[1], 10),
    )[0];
    expect(cellExt).toBeGreaterThan(0);
    // Natural 320px is page-scaled to 320·contentPx/800, then clamped to
    // the 40% cell content width: 0.4·contentPx − 16px.
    const contentPx = 9638 / 15;
    expect(pageExt / 9525).toBeCloseTo((320 * contentPx) / 800, 0);
    expect(cellExt / 9525).toBeCloseTo(0.4 * contentPx - 16, 0);
  });
});
