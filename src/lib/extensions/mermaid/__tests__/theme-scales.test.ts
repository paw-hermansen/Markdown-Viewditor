import { describe, expect, it } from "vitest";
import {
  contrastInk,
  mermaidScaleVariables,
  repairC4HardcodedPaint,
} from "../renderer";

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
