import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RESET } from "../../fence-options";
import {
  LAYOUT_CELL_SCHEMA,
  LAYOUT_COLUMN_SCHEMA,
  LAYOUT_CONTAINER_SCHEMA,
} from "../schema";
import {
  effectiveScale,
  parseColumnSpecs,
  resolveLayoutGrid,
} from "../resolve";

/** Cells with no attributes, `n` of them. */
function bareCells(n: number): Array<string | null> {
  return Array.from({ length: n }, () => null);
}

describe("layout schemas", () => {
  it("declares scale at all three tiers with the same range", () => {
    for (const schema of [
      LAYOUT_CONTAINER_SCHEMA,
      LAYOUT_COLUMN_SCHEMA,
      LAYOUT_CELL_SCHEMA,
    ]) {
      expect(schema.scale).toBeDefined();
      expect(schema.scale.type).toBe("number");
      expect(schema.scale.min).toBe(0.25);
      expect(schema.scale.max).toBe(4);
    }
    expect(LAYOUT_CONTAINER_SCHEMA.scale.default).toBe(1);
  });

  it("declares cols values and col1..col12 slots", () => {
    expect(LAYOUT_CONTAINER_SCHEMA.cols.values).toContain("auto");
    expect(LAYOUT_CONTAINER_SCHEMA.cols.values).toContain("row");
    expect(LAYOUT_CONTAINER_SCHEMA.cols.values).toContain("12");
    expect(LAYOUT_CONTAINER_SCHEMA.col1).toBeDefined();
    expect(LAYOUT_CONTAINER_SCHEMA.col12).toBeDefined();
    expect(LAYOUT_CONTAINER_SCHEMA.widths).toBeDefined();
  });

  it("uses inherit sentinels at the column and cell tiers", () => {
    expect(LAYOUT_COLUMN_SCHEMA.align.default).toBe("");
    expect(LAYOUT_CELL_SCHEMA.valign.default).toBe("");
    expect(LAYOUT_COLUMN_SCHEMA.width.default).toBe("equal");
    expect(LAYOUT_CELL_SCHEMA.span.default).toBe(1);
  });
});

describe("resolveLayoutGrid — column counts & placement", () => {
  it("defaults to a single row sized by cell spans (cols=row)", () => {
    const grid = resolveLayoutGrid({}, null, bareCells(3));
    expect(grid.mode).toBe("grid");
    expect(grid.colCount).toBe(3);
    expect(grid.rows).toHaveLength(1);
    expect(grid.rows[0].map((c) => c.col)).toEqual([1, 2, 3]);
    expect(grid.gridTemplateColumns).toBe("repeat(3, minmax(0, 1fr))");
  });

  it("wraps cells into rows of N for explicit cols=1..12", () => {
    const grid = resolveLayoutGrid({}, "cols=2", bareCells(5));
    expect(grid.colCount).toBe(2);
    expect(grid.rows.map((row) => row.map((c) => c.index))).toEqual([
      [0, 1],
      [2, 3],
      [4],
    ]);
  });

  it("uses natural-width flow mode for cols=auto", () => {
    const grid = resolveLayoutGrid({}, "cols=auto", bareCells(3));
    expect(grid.mode).toBe("auto");
    expect(grid.colCount).toBe(3);
    expect(grid.rows).toHaveLength(1);
    expect(grid.gridTemplateColumns).toBe("repeat(3, auto)");
  });

  it("sizes cols=row by total span, not cell count", () => {
    const grid = resolveLayoutGrid({}, null, ["span=2", null]);
    expect(grid.colCount).toBe(3);
    expect(grid.rows).toHaveLength(1);
    expect(grid.rows[0]).toHaveLength(2);
    expect(grid.rows[0][0]).toMatchObject({ col: 1, span: 2 });
    expect(grid.rows[0][1]).toMatchObject({ col: 3, span: 1 });
  });

  it("clamps the column count to 12 and wraps the overflow row", () => {
    const grid = resolveLayoutGrid({}, null, bareCells(15));
    expect(grid.colCount).toBe(12);
    expect(grid.rows).toHaveLength(2);
    expect(grid.rows[0]).toHaveLength(12);
    expect(grid.rows[1]).toHaveLength(3);
  });

  it("wraps a span that does not fit the remaining columns", () => {
    const grid = resolveLayoutGrid({}, "cols=2", ["span=2", null, null]);
    expect(grid.rows.map((row) => row.map((c) => c.index))).toEqual([
      [0],
      [1, 2],
    ]);
    expect(grid.rows[0][0].span).toBe(2);
  });

  it("clamps span to the column count", () => {
    const grid = resolveLayoutGrid({}, "cols=2", ["span=5"]);
    expect(grid.rows).toHaveLength(1);
    expect(grid.rows[0][0].span).toBe(2);
  });
});

describe("resolveLayoutGrid — track widths", () => {
  it("gives unspecified columns equal shares", () => {
    const grid = resolveLayoutGrid({}, "cols=2", bareCells(2));
    expect(grid.gridTemplateColumns).toBe("repeat(2, minmax(0, 1fr))");
    expect(grid.columns.map((c) => c.weight)).toEqual([50, 50]);
  });

  it('distributes the remainder around col2="width=40" (2 cols)', () => {
    const grid = resolveLayoutGrid({}, 'cols=2 col2="width=40"', bareCells(2));
    expect(grid.gridTemplateColumns).toBe("minmax(0, 60fr) minmax(0, 40fr)");
    expect(grid.columns[1].spec).toBe(40);
    expect(grid.columns[0].weight).toBeCloseTo(60);
  });

  it('distributes the remainder around col2="width=40" (3 cols)', () => {
    const grid = resolveLayoutGrid({}, 'cols=3 col2="width=40"', bareCells(3));
    expect(grid.gridTemplateColumns).toBe(
      "minmax(0, 30fr) minmax(0, 40fr) minmax(0, 30fr)",
    );
  });

  it("generates natural tracks for width=auto", () => {
    const grid = resolveLayoutGrid(
      {},
      'cols=3 col2="width=auto"',
      bareCells(3),
    );
    expect(grid.gridTemplateColumns).toBe("minmax(0, 1fr) auto minmax(0, 1fr)");
    expect(grid.columns[1].weight).toBeNull();
  });

  it("falls back to equal shares and renormalizes when weights overflow 100", () => {
    const grid = resolveLayoutGrid(
      {},
      'cols=3 col1="width=80" col2="width=80"',
      bareCells(3),
    );
    expect(grid.columns[0].weight).toBeCloseTo(50);
    expect(grid.columns[1].weight).toBeCloseTo(50);
    expect(grid.columns[2].weight).toBeCloseTo(100 / 3);
    expect(grid.gridTemplateColumns).toBe(
      "minmax(0, 50fr) minmax(0, 50fr) minmax(0, 33.3333fr)",
    );
    expect(grid.warnings).toEqual([]);
  });

  it("keeps tracks natural in cols=auto while pinned widths keep fr weights", () => {
    const grid = resolveLayoutGrid(
      {},
      'cols=auto col2="width=40"',
      bareCells(2),
    );
    expect(grid.mode).toBe("auto");
    expect(grid.columns[0].css).toBe("auto");
    expect(grid.gridTemplateColumns).toBe("auto minmax(0, 1fr)");
  });
});

describe("resolveLayoutGrid — widths sugar", () => {
  it('expands widths="60,40" and implies cols=2', () => {
    const grid = resolveLayoutGrid({}, 'widths="60,40"', bareCells(2));
    expect(grid.colCount).toBe(2);
    expect(grid.gridTemplateColumns).toBe("minmax(0, 60fr) minmax(0, 40fr)");
    expect(grid.warnings).toEqual([]);
  });

  it('lets explicit colN="width=..." beat the matching widths entry', () => {
    const grid = resolveLayoutGrid(
      {},
      'widths="60,40" col1="width=70"',
      bareCells(2),
    );
    expect(grid.gridTemplateColumns).toBe("minmax(0, 70fr) minmax(0, 40fr)");
  });

  it("warns and lets cols win on a length mismatch", () => {
    const grid = resolveLayoutGrid({}, 'cols=3 widths="60,40"', bareCells(3));
    expect(grid.colCount).toBe(3);
    expect(grid.warnings).toHaveLength(1);
    expect(grid.warnings[0]).toContain("widths");
    // Missing entry is unspecified: (100 − 100) … S = 100 → fallback share.
    expect(grid.columns[2].weight).toBeCloseTo(100 / 3);
  });

  it("leaves missing entries unspecified and warns", () => {
    const grid = resolveLayoutGrid({}, 'cols=2 widths="60"', bareCells(2));
    expect(grid.warnings).toHaveLength(1);
    expect(grid.gridTemplateColumns).toBe("minmax(0, 60fr) minmax(0, 40fr)");
  });

  it("warns on invalid entries and leaves the track unspecified", () => {
    const grid = resolveLayoutGrid({}, 'widths="60,banana"', bareCells(2));
    expect(grid.warnings).toHaveLength(1);
    expect(grid.warnings[0]).toContain("widths[2]");
    expect(grid.gridTemplateColumns).toBe("minmax(0, 60fr) minmax(0, 40fr)");
  });

  it('parses mixed entries like widths="auto,40"', () => {
    const grid = resolveLayoutGrid({}, 'widths="auto,40"', bareCells(2));
    expect(grid.warnings).toEqual([]);
    expect(grid.columns[0].spec).toBe("auto");
    expect(grid.columns[1].spec).toBe(40);
    expect(grid.gridTemplateColumns).toBe("auto minmax(0, 1fr)");
  });
});

describe("resolveLayoutGrid — container id", () => {
  it("captures the #id sugar onto the grid", () => {
    const grid = resolveLayoutGrid({}, "cols=2 #demo-bullets", bareCells(2));
    expect(grid.id).toBe("demo-bullets");
  });

  it("accepts the id=name longhand and lets the last id win", () => {
    const grid = resolveLayoutGrid({}, "#first id=second", bareCells(1));
    expect(grid.id).toBe("second");
  });

  it("stringifies a numeric id", () => {
    const grid = resolveLayoutGrid({}, "id=123", bareCells(1));
    expect(grid.id).toBe("123");
  });

  it("ignores ids from the directive and cell tiers", () => {
    const grid = resolveLayoutGrid({ id: "from-directive" }, null, [
      "{#from-cell}",
    ]);
    expect(grid.id).toBe("");
    expect(grid.warnings).toEqual([]);
  });

  it("warns and drops an invalid id", () => {
    const grid = resolveLayoutGrid({}, 'id="my id!"', bareCells(1));
    expect(grid.id).toBe("");
    expect(grid.warnings).toHaveLength(1);
    expect(grid.warnings[0]).toContain("invalid id");
  });

  it("treats !id as a no-op reset", () => {
    const grid = resolveLayoutGrid({}, "!id", bareCells(1));
    expect(grid.id).toBe("");
    expect(grid.warnings).toEqual([]);
  });
});

describe("resolveLayoutGrid — 3-tier inheritance & resets", () => {
  it("merges directive state under container attrs", () => {
    const grid = resolveLayoutGrid({ align: "center", gap: 20 }, "gap=30", [
      null,
    ]);
    expect(grid.gap).toBe(30);
    expect(grid.align).toBe("center");
    expect(grid.rows[0][0].align).toBe("center");
  });

  it("inherits Container → Column → Cell for align", () => {
    const grid = resolveLayoutGrid({}, 'cols=2 col2="align=right"', [
      null,
      null,
    ]);
    expect(grid.rows[0][0].align).toBe("left"); // container default
    expect(grid.rows[0][1].align).toBe("right"); // column

    const cellWins = resolveLayoutGrid({}, 'cols=2 col2="align=right"', [
      null,
      "align=left",
    ]);
    expect(cellWins.rows[0][1].align).toBe("left"); // cell override
  });

  it("resolves scale nearest-wins (not a product)", () => {
    const grid = resolveLayoutGrid({}, 'scale=0.8 cols=2 col1="scale=1.2"', [
      null,
      "{scale=1.5}",
    ]);
    expect(grid.scale).toBe(0.8);
    expect(grid.rows[0][0].scale).toBeCloseTo(1.2); // column beats container
    expect(grid.rows[0][1].scale).toBeCloseTo(1.5); // cell beats all

    const cellBeatsColumn = resolveLayoutGrid({}, 'cols=2 col1="scale=1.2"', [
      "scale=0.5",
      null,
    ]);
    expect(cellBeatsColumn.rows[0][0].scale).toBeCloseTo(0.5);
    expect(cellBeatsColumn.rows[0][1].scale).toBe(1); // default
  });

  it("merges colN key-by-key across directive and container", () => {
    const grid = resolveLayoutGrid(
      { col2: "width=40 align=right" },
      'col2="align=center"',
      bareCells(2),
    );
    expect(grid.columns[1].spec).toBe(40); // kept from the directive
    expect(grid.rows[0][1].align).toBe("center"); // overridden by :::
  });

  it("resets the whole column config on !colN", () => {
    const grid = resolveLayoutGrid({ col2: "width=40" }, "!col2", bareCells(2));
    expect(grid.columns[1].spec).toBeNull();
    expect(grid.gridTemplateColumns).toBe("repeat(2, minmax(0, 1fr))");
  });

  it("reverts a single column key on !width", () => {
    const grid = resolveLayoutGrid(
      { col2: "width=40" },
      'col2="!width"',
      bareCells(2),
    );
    expect(grid.columns[1].spec).toBeNull();
  });

  it("ignores a directive column config that was reset", () => {
    const grid = resolveLayoutGrid(
      { col2: RESET },
      'col2="width=40"',
      bareCells(2),
    );
    expect(grid.columns[1].spec).toBe(40);
  });

  it("maps container overflow=wrap to fit at cell level", () => {
    const grid = resolveLayoutGrid({}, "overflow=wrap", [null]);
    expect(grid.overflow).toBe("wrap");
    expect(grid.rows[0][0].overflow).toBe("fit");
  });

  it("resolves border across tiers (holes included)", () => {
    const containerGrid = resolveLayoutGrid({}, "border cols=2", [
      null,
      "border=false",
    ]);
    expect(containerGrid.border).toBe(true);
    expect(containerGrid.hasBorders).toBe(true);
    expect(containerGrid.rows[0][0].border).toBe(true);
    expect(containerGrid.rows[0][1].border).toBe(false); // hole

    const columnGrid = resolveLayoutGrid({}, 'cols=2 col2="border"', [
      null,
      null,
    ]);
    expect(columnGrid.hasBorders).toBe(true);
    expect(columnGrid.rows[0][0].border).toBe(false);
    expect(columnGrid.rows[0][1].border).toBe(true); // column band

    const cellGrid = resolveLayoutGrid({}, "cols=2", ["border", null]);
    expect(cellGrid.hasBorders).toBe(true); // emphasis box drives the regime
    expect(cellGrid.rows[0][0].border).toBe(true);
    expect(cellGrid.rows[0][1].border).toBe(false);

    const plain = resolveLayoutGrid({}, "cols=2", [null, null]);
    expect(plain.border).toBe(false);
    expect(plain.hasBorders).toBe(false);
  });

  it("warns when a colN config exceeds the column count", () => {
    const grid = resolveLayoutGrid({}, 'cols=2 col3="width=40"', bareCells(2));
    expect(grid.warnings).toHaveLength(1);
    expect(grid.warnings[0]).toContain("col3");
    expect(grid.columns).toHaveLength(2);
  });

  it("carries container scalars onto the grid", () => {
    const grid = resolveLayoutGrid(
      {},
      "gap=20 valign=center border",
      bareCells(1),
    );
    expect(grid.gap).toBe(20);
    expect(grid.valign).toBe("center");
    expect(grid.border).toBe(true);
  });
});

describe("parseColumnSpecs", () => {
  it("returns one merged config per column index", () => {
    const specs = parseColumnSpecs(
      { col1: "width=30" },
      { col1: "align=right" },
      3,
    );
    expect(specs).toHaveLength(3);
    expect(specs[0]).toMatchObject({ width: "30", align: "right" });
    expect(specs[1]).toEqual({});
    expect(specs[2]).toEqual({});
  });

  it("clears the column config when the container resets it", () => {
    const specs = parseColumnSpecs({ col1: "width=30" }, { col1: RESET }, 1);
    expect(specs[0]).toEqual({});
  });
});

describe("effectiveScale", () => {
  it("multiplies the cell scale with a fence's own scale", () => {
    expect(effectiveScale(1.5, 2)).toBe(3);
    expect(effectiveScale(0.5)).toBe(0.5);
    expect(effectiveScale(1)).toBe(1);
  });
});

// Silence validation warnings (asserted via the returned warnings array).
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});
