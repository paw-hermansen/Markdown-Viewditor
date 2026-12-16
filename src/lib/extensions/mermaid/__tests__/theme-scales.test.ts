import { describe, expect, it } from "vitest";
import {
  repairC4HardcodedPaint,
  repairTimelineHardcodedPaint,
} from "../renderer";
import {
  appThemeVariables,
  contrastInk,
  mermaidScaleVariables,
} from "../theme";

describe("repairC4HardcodedPaint", () => {
  it("remaps C4's hard-coded relationship paint to the theme ink", () => {
    const svg =
      '<line stroke="#444444" x1="0"/><text fill="#444444">Uses</text>';
    expect(repairC4HardcodedPaint(svg, "#cccccc")).toBe(
      '<line stroke="#cccccc" x1="0"/><text fill="#cccccc">Uses</text>',
    );
  });

  it("leaves other paint alone", () => {
    const svg = '<rect fill="#4d1037"/><text fill="#cccccc">x</text>';
    expect(repairC4HardcodedPaint(svg, "#cccccc")).toBe(svg);
  });
});

describe("mermaidScaleVariables", () => {
  it("cycles the categorical palette through the 12 scales", () => {
    const vars = mermaidScaleVariables(["#111111", "#eeeeee"]);
    expect(vars.cScale0).toBe("#111111");
    expect(vars.cScale2).toBe("#111111");
    expect(vars.pie1).toBe("#111111");
    expect(vars.git0).toBe("#111111");
    // Label ink contrasts its fill.
    expect(vars.cScaleLabel0).not.toBe(vars.cScale0);
    expect(vars.cScaleLabel1).not.toBe(vars.cScale1);
  });

  it("replaces pie black hairlines and translucency", () => {
    const vars = mermaidScaleVariables(["#4c78a8"]);
    expect(vars.pieStrokeColor).toBe("none");
    expect(vars.pieOuterStrokeColor).toBe("none");
    expect(vars.pieOpacity).toBe("1");
  });
});

describe("contrastInk", () => {
  it("picks dark ink on light fills and light ink on dark fills", () => {
    expect(contrastInk("#ffffff")).toBe("#1a1a1a");
    expect(contrastInk("#111111")).toBe("#f0f0f0");
    expect(contrastInk("#eee")).toBe("#1a1a1a");
    expect(contrastInk("rgb(1, 2, 3)")).toBe("#f0f0f0");
  });
});

describe("repairTimelineHardcodedPaint", () => {
  it("remaps the hard-coded axis and line paint on dark themes", () => {
    const svg =
      '<line stroke="black" stroke-dasharray="5,5"/><line stroke="#666"/><text fill="#666">2020</text>';
    expect(repairTimelineHardcodedPaint(svg, "#cccccc")).toBe(
      '<line stroke="#cccccc" stroke-dasharray="5,5"/><line stroke="#cccccc"/><text fill="#cccccc">2020</text>',
    );
  });
});

describe("appThemeVariables (dark surfaces)", () => {
  it("replaces the near-black tertiary derivation with a visible surface", () => {
    const vars = appThemeVariables(true);
    expect(vars.tertiaryColor).toBe("#555b63");
    expect(vars.darkMode).toBe(true);
    // Base derives these as literal light values even with darkMode —
    // white rows/sections would land on the dark page without the shim.
    expect(vars.altSectionBkgColor).toBe(vars.attributeBackgroundColorOdd);
    expect(vars.altSectionBkgColor).not.toBe("white");
    expect(vars.attributeBackgroundColorEven).not.toBe("#f2f2f2");
  });

  it("keeps the light palette clear of the dark shim", () => {
    const vars = appThemeVariables(false);
    expect(vars.tertiaryColor).toBeUndefined();
    expect(vars.darkMode).toBeUndefined();
    expect(vars.altSectionBkgColor).toBeUndefined();
  });
});
