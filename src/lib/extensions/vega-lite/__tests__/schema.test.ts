import { describe, expect, it } from "vitest";
import {
  narrowVegaLiteOptions,
  resolveVegaLiteOptions,
  VEGA_LITE_OPTIONS_SCHEMA,
} from "../schema";

describe("VEGA_LITE_OPTIONS_SCHEMA", () => {
  it("declares the four host options with sane defaults", () => {
    expect(Object.keys(VEGA_LITE_OPTIONS_SCHEMA).sort()).toEqual([
      "align",
      "fitToWidth",
      "scale",
      "theme",
    ]);
    expect(VEGA_LITE_OPTIONS_SCHEMA.align.default).toBe("center");
    expect(VEGA_LITE_OPTIONS_SCHEMA.scale.default).toBe(1);
    expect(VEGA_LITE_OPTIONS_SCHEMA.scale.min).toBe(0.25);
    expect(VEGA_LITE_OPTIONS_SCHEMA.scale.max).toBe(4);
    expect(VEGA_LITE_OPTIONS_SCHEMA.fitToWidth.default).toBe(true);
    expect(VEGA_LITE_OPTIONS_SCHEMA.theme.default).toBe("auto");
    expect(VEGA_LITE_OPTIONS_SCHEMA.theme.values).toEqual([
      "auto",
      "light",
      "dark",
    ]);
  });
});

describe("resolveVegaLiteOptions", () => {
  it("fills defaults for an empty options record", () => {
    expect(resolveVegaLiteOptions({})).toEqual({
      align: "center",
      scale: 1,
      fitToWidth: true,
      theme: "auto",
    });
  });

  it("passes through valid explicit values", () => {
    expect(
      resolveVegaLiteOptions({
        align: "left",
        scale: 2,
        fitToWidth: false,
        theme: "dark",
      }),
    ).toEqual({ align: "left", scale: 2, fitToWidth: false, theme: "dark" });
  });

  it("degrades invalid values to defaults", () => {
    expect(
      resolveVegaLiteOptions({ align: "middle", theme: "forest" }),
    ).toEqual({ align: "center", scale: 1, fitToWidth: true, theme: "auto" });
  });
});

describe("narrowVegaLiteOptions", () => {
  it("narrows an already-merged record (pre-render path)", () => {
    expect(
      narrowVegaLiteOptions({
        align: "right",
        scale: 1,
        fitToWidth: true,
        theme: "light",
      }),
    ).toEqual({ align: "right", scale: 1, fitToWidth: true, theme: "light" });
  });

  it("treats non-boolean fitToWidth as true (only false disables)", () => {
    expect(narrowVegaLiteOptions({ fitToWidth: undefined }).fitToWidth).toBe(
      true,
    );
    expect(narrowVegaLiteOptions({ fitToWidth: false }).fitToWidth).toBe(false);
  });
});
