import { describe, expect, it } from "vitest";
import { applyCellFallbacks, isExplicit } from "../cell-fallback";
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
