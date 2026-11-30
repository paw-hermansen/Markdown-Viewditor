// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { bakeSvgTextStyles } from "../svg-fonts";

afterEach(() => {
  vi.restoreAllMocks();
});

/** Stub the canvas metrics used for generic-family detection. */
function stubMeasure(widthFor: (font: string) => number): void {
  const ctx = {
    font: "",
    measureText: (text: string) => ({
      width: widthFor(ctx.font),
    }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
}

describe("bakeSvgTextStyles", () => {
  it("bakes computed px font sizes into inline style", () => {
    // jsdom reports `medium` for SVG font sizes — stub the browser oracle.
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      (el: Element) =>
        ({
          fontSize: el.tagName.toLowerCase() === "tspan" ? "10.5px" : "14px",
        }) as CSSStyleDeclaration,
    );
    const out = bakeSvgTextStyles(
      '<svg><text font-size="0.75em"><tspan>x</tspan></text></svg>',
    );
    expect(out).toContain('style="font-size:14px"');
    expect(out).toContain('style="font-size:10.5px"');
  });

  it("replaces existing font-size styles and keeps the rest", () => {
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      () => ({ fontSize: "10.5px" }) as CSSStyleDeclaration,
    );
    const out = bakeSvgTextStyles(
      '<svg><text style="fill:#fff;font-size:3px">x</text></svg>',
    );
    expect(out).toContain("fill:#fff");
    expect((out.match(/font-size:/g) ?? []).length).toBe(1);
    expect(out).not.toContain("font-size:3px");
  });

  it("resolves generic font families to the font the browser matches", () => {
    // The generic probe matches Cantarell's width only → the browser is
    // rendering labels with Cantarell (Linux's sans-serif default).
    stubMeasure((font) =>
      font.includes("Cantarell") || font.endsWith("sans-serif") ? 500 : 480,
    );
    const out = bakeSvgTextStyles(
      '<svg><text font-family="&quot;Open Sans&quot;, sans-serif">x</text></svg>',
    );
    expect(out).toContain(
      'font-family="&quot;Open Sans&quot;, &quot;Cantarell&quot;"',
    );
    expect(out).toContain(
      "font-family:&quot;Open Sans&quot;, &quot;Cantarell&quot;",
    );
  });

  it("keeps concrete families and unresolvable generics untouched", () => {
    // Generic resolves to 500; no candidate matches it.
    stubMeasure((font) => (font.endsWith("sans-serif") ? 500 : 480));
    const out = bakeSvgTextStyles(
      '<svg><text font-family="Verdana, sans-serif">x</text></svg>',
    );
    expect(out).toContain('font-family="Verdana, sans-serif"');
    expect(out).not.toContain("style=");
  });

  it("passes non-SVG input through unchanged", () => {
    expect(bakeSvgTextStyles("not svg")).toBe("not svg");
  });
});
