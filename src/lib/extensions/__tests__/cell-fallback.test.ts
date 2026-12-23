import { describe, expect, it } from "vitest";
import {
  applyCellFallbacks,
  cellAlignFallback,
  isExplicit,
} from "../cell-fallback";
import type { FenceOptionSchema } from "../types";

const schema: FenceOptionSchema = {
  align: {
    type: "string",
    default: "center",
    values: ["left", "center", "right"],
  },
  fitToWidth: { type: "boolean", default: true },
  scale: { type: "number", default: 1, min: 0.25, max: 4 },
};

const mergedDefaults = { align: "center", fitToWidth: true, scale: 1 };

describe("applyCellFallbacks", () => {
  it("maps cell overflow to the fitToWidth fallback (§6.3)", () => {
    const scroll = applyCellFallbacks(
      schema,
      mergedDefaults,
      {},
      {},
      {
        overflow: "scroll",
      },
    );
    expect(scroll.fitToWidth).toBe(false); // keep size, scroll

    const fit = applyCellFallbacks(
      schema,
      mergedDefaults,
      {},
      {},
      {
        overflow: "fit",
      },
    );
    expect(fit.fitToWidth).toBe(true); // shrink to fit
  });

  it("lets explicit fitToWidth win at either layer", () => {
    // The explicit value reaches `mergedOpts` through `mergeOptions`; the
    // fallback must not override it.
    const fenceWins = applyCellFallbacks(
      schema,
      { ...mergedDefaults, fitToWidth: true },
      { fitToWidth: true },
      {},
      { overflow: "scroll" },
    );
    expect(fenceWins.fitToWidth).toBe(true);

    const directiveWins = applyCellFallbacks(
      schema,
      { ...mergedDefaults, fitToWidth: true },
      {},
      { fitToWidth: true },
      { overflow: "scroll" },
    );
    expect(directiveWins.fitToWidth).toBe(true);

    const fenceScroll = applyCellFallbacks(
      schema,
      { ...mergedDefaults, fitToWidth: false },
      { fitToWidth: false },
      {},
      { overflow: "fit" },
    );
    expect(fenceScroll.fitToWidth).toBe(false);
  });

  it("ignores overflow on schemas without fitToWidth", () => {
    const noFit: FenceOptionSchema = {
      align: {
        type: "string",
        default: "center",
        values: ["left", "center", "right"],
      },
    };
    const result = applyCellFallbacks(
      noFit,
      { align: "center" },
      {},
      {},
      {
        overflow: "scroll",
      },
    );
    expect(result).toEqual({ align: "center" });
  });

  it("composes align and scale with overflow", () => {
    const result = applyCellFallbacks(
      schema,
      mergedDefaults,
      {},
      {},
      { align: "right", scale: 1.5, overflow: "scroll" },
    );
    expect(result).toEqual({ align: "right", fitToWidth: false, scale: 1.5 });

    const explicitAlign = applyCellFallbacks(
      schema,
      { ...mergedDefaults, align: "left" },
      { align: "left" },
      {},
      { align: "right" },
    );
    expect(explicitAlign.align).toBe("left"); // fence attr wins
  });
});

describe("isExplicit", () => {
  it("treats presence without RESET as explicit", () => {
    expect(isExplicit({ fitToWidth: false }, "fitToWidth")).toBe(true);
    expect(isExplicit({ fitToWidth: true }, "fitToWidth")).toBe(true);
    expect(isExplicit({}, "fitToWidth")).toBe(false);
    expect(isExplicit({ fitToWidth: undefined }, "fitToWidth")).toBe(false);
  });
});

describe("the cell scale's size option", () => {
  it("folds into schema-declared diagram sizes only (scale/maxWidth)", () => {
    // Math's `fontsize` is deliberately NOT a cell-scale size option: the
    // cell's scale is a font-size multiplier on the cell (§6.4) and math is
    // em-based, so it inherits the scale on screen while the raster and
    // MathML paths multiply at their emit. Folding here would double-scale.
    const mathLike: FenceOptionSchema = {
      fontsize: { type: "number", default: 1, min: 0.3, max: 5 },
    };
    const scaled = applyCellFallbacks(
      mathLike,
      { fontsize: 1.5 },
      {},
      {},
      { scale: 2 },
    );
    expect(scaled.fontsize).toBe(1.5);

    const diagramLike: FenceOptionSchema = {
      maxWidth: { type: "number", default: 800, min: 200, max: 2000 },
    };
    const scaledDiagram = applyCellFallbacks(
      diagramLike,
      { maxWidth: 800 },
      {},
      {},
      { scale: 2 },
    );
    expect(scaledDiagram.maxWidth).toBe(1600);
  });
});

describe("cellAlignFallback", () => {
  it("returns the cell align when neither layer set an alignment", () => {
    expect(cellAlignFallback(schema, {}, {}, { align: "right" })).toBe("right");
  });

  it("suppresses the fallback when align is explicit at either layer", () => {
    expect(
      cellAlignFallback(schema, { align: "left" }, {}, { align: "right" }),
    ).toBeNull();
    expect(
      cellAlignFallback(schema, {}, { align: "left" }, { align: "right" }),
    ).toBeNull();
  });

  it("treats alias keys as explicit alignment (fleqn semantics)", () => {
    expect(
      cellAlignFallback(schema, { leqno: true }, {}, { align: "right" }, [
        "leqno",
      ]),
    ).toBeNull();
    expect(
      cellAlignFallback(schema, {}, { leqno: true }, { align: "right" }, [
        "leqno",
      ]),
    ).toBeNull();
    // Without the alias list the key is not an alignment setter.
    expect(
      cellAlignFallback(schema, { leqno: true }, {}, { align: "right" }),
    ).toBe("right");
  });

  it("ignores empty or absent cell align and schemas without align", () => {
    expect(cellAlignFallback(schema, {}, {}, { align: "" })).toBeNull();
    expect(cellAlignFallback(schema, {}, {}, {})).toBeNull();
    const noAlign: FenceOptionSchema = {
      scale: { type: "number", default: 1 },
    };
    expect(cellAlignFallback(noAlign, {}, {}, { align: "right" })).toBeNull();
  });

  it("is what applyCellFallbacks honors for alias keys", () => {
    const aliased = applyCellFallbacks(
      schema,
      mergedDefaults,
      { leqno: true },
      {},
      { align: "right" },
      ["leqno"],
    );
    expect(aliased.align).toBe("center"); // alias beats the cell fallback

    const plain = applyCellFallbacks(
      schema,
      mergedDefaults,
      {},
      {},
      {
        align: "right",
      },
    );
    expect(plain.align).toBe("right");
  });
});
