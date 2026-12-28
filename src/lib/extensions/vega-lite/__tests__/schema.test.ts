import { describe, expect, it } from "vitest";
import {
  narrowVegaLiteOptions,
  resolveThemeName,
  resolveVegaLiteOptions,
  VEGA_LITE_OPTIONS_SCHEMA,
} from "../schema";
import { FIXED_DIAGRAM_THEME_NAMES } from "$lib/utils/diagram-colors";

describe("VEGA_LITE_OPTIONS_SCHEMA", () => {
  it("declares the host options and source flag with sane defaults", () => {
    expect(Object.keys(VEGA_LITE_OPTIONS_SCHEMA).sort()).toEqual([
      "align",
      "fitToWidth",
      "scale",
      "source",
      "theme",
    ]);
    expect(VEGA_LITE_OPTIONS_SCHEMA.source.default).toBe(false);
    expect(VEGA_LITE_OPTIONS_SCHEMA.align.default).toBe("center");
    expect(VEGA_LITE_OPTIONS_SCHEMA.scale.default).toBe(1);
    expect(VEGA_LITE_OPTIONS_SCHEMA.scale.min).toBe(0.25);
    expect(VEGA_LITE_OPTIONS_SCHEMA.scale.max).toBe(4);
    expect(VEGA_LITE_OPTIONS_SCHEMA.fitToWidth.default).toBe(true);
    expect(VEGA_LITE_OPTIONS_SCHEMA.theme.default).toBe("quiet");
  });

  it("accepts the two adaptive voices and every fixed diagram theme", () => {
    const values = VEGA_LITE_OPTIONS_SCHEMA.theme.values ?? [];
    expect(values).toContain("quiet");
    expect(values).toContain("tinted");
    for (const name of FIXED_DIAGRAM_THEME_NAMES) {
      expect(values).toContain(name);
    }
    // Deprecated / alias values stay accepted so older documents render
    // without a console warning.
    for (const alias of ["auto", "light", "dark"]) {
      expect(values).toContain(alias);
    }
  });
});

describe("resolveThemeName (alias resolution)", () => {
  it("keeps the adaptive voices and fixed theme names as-is", () => {
    expect(resolveThemeName("quiet")).toBe("quiet");
    expect(resolveThemeName("tinted")).toBe("tinted");
    expect(resolveThemeName("ocean-dark")).toBe("ocean-dark");
  });

  it("maps the deprecated auto alias and the light/dark aliases", () => {
    expect(resolveThemeName("auto")).toBe("quiet");
    expect(resolveThemeName("light")).toBe("paper");
    expect(resolveThemeName("dark")).toBe("charcoal");
  });

  it("degrades unrecognized values to quiet", () => {
    expect(resolveThemeName("forest")).toBe("quiet");
    expect(resolveThemeName(undefined)).toBe("quiet");
    expect(resolveThemeName(42)).toBe("quiet");
  });
});

describe("resolveVegaLiteOptions", () => {
  it("fills defaults for an empty options record", () => {
    expect(resolveVegaLiteOptions({})).toEqual({
      align: "center",
      scale: 1,
      fitToWidth: true,
      theme: "quiet",
      documentThemes: true,
    });
  });

  it("passes through valid explicit values, resolving theme aliases", () => {
    expect(
      resolveVegaLiteOptions({
        align: "left",
        scale: 2,
        fitToWidth: false,
        theme: "dark",
      }),
    ).toEqual({
      align: "left",
      scale: 2,
      fitToWidth: false,
      theme: "charcoal",
      documentThemes: true,
    });
  });

  it("degrades invalid values to defaults", () => {
    expect(
      resolveVegaLiteOptions({ align: "middle", theme: "forest" }),
    ).toEqual({
      align: "center",
      scale: 1,
      fitToWidth: true,
      theme: "quiet",
      documentThemes: true,
    });
  });

  it("carries the export's keep-diagram-themes toggle", () => {
    // Not a fence/directive option: the ODT/DOCX export dialog owns it and
    // `buildVegaLiteOptions` sets it on the narrowed record.
    expect(
      narrowVegaLiteOptions({ documentThemes: false }).documentThemes,
    ).toBe(false);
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
    ).toEqual({
      align: "right",
      scale: 1,
      fitToWidth: true,
      theme: "paper",
      documentThemes: true,
    });
  });

  it("treats non-boolean fitToWidth as true (only false disables)", () => {
    expect(narrowVegaLiteOptions({ fitToWidth: undefined }).fitToWidth).toBe(
      true,
    );
    expect(narrowVegaLiteOptions({ fitToWidth: false }).fitToWidth).toBe(false);
  });
});
