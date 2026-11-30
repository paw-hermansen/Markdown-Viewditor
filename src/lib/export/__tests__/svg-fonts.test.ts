// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { bakeSvgFontSizes } from "../svg-fonts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("bakeSvgFontSizes", () => {
  it("bakes computed px into inline style on text and tspans", () => {
    // jsdom reports `medium` for SVG font sizes — stub the browser oracle.
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      (el: Element) =>
        ({
          fontSize: el.tagName.toLowerCase() === "tspan" ? "10.5px" : "14px",
        }) as CSSStyleDeclaration,
    );
    const out = bakeSvgFontSizes(
      '<svg><text font-size="0.75em"><tspan>x</tspan></text></svg>',
    );
    expect(out).toContain('style="font-size:14px"');
    expect(out).toContain('style="font-size:10.5px"');
  });

  it("replaces existing font-size styles and keeps the rest", () => {
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      () => ({ fontSize: "10.5px" }) as CSSStyleDeclaration,
    );
    const out = bakeSvgFontSizes(
      '<svg><text style="fill:#fff;font-size:3px">x</text></svg>',
    );
    expect(out).toContain("fill:#fff");
    expect((out.match(/font-size:/g) ?? []).length).toBe(1);
    expect(out).not.toContain("font-size:3px");
  });

  it("leaves elements untouched when computed size is not absolute px", () => {
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      () => ({ fontSize: "0.75em" }) as CSSStyleDeclaration,
    );
    const out = bakeSvgFontSizes(
      '<svg><text font-size="0.75em">x</text></svg>',
    );
    expect(out).toContain('font-size="0.75em"');
    expect(out).not.toContain("style=");
  });

  it("passes non-SVG input through unchanged", () => {
    expect(bakeSvgFontSizes("not svg")).toBe("not svg");
  });
});
