// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  isDarkColor,
  isTransparentColor,
  parseCssColor,
  relativeLuminance,
  resolveViewerPageFill,
} from "../color";

describe("parseCssColor", () => {
  it("parses hex notations", () => {
    expect(parseCssColor("#000")).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseCssColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseCssColor("#0d1117")).toEqual({ r: 13, g: 17, b: 23, a: 1 });
    expect(parseCssColor("#00000080")?.a).toBeCloseTo(0.5, 1);
    expect(parseCssColor("#0000")?.a).toBe(0);
  });

  it("parses rgb()/rgba() in comma and space syntax", () => {
    expect(parseCssColor("rgb(13, 17, 23)")).toEqual({
      r: 13,
      g: 17,
      b: 23,
      a: 1,
    });
    expect(parseCssColor("rgba(255, 255, 255, 0.5)")).toEqual({
      r: 255,
      g: 255,
      b: 255,
      a: 0.5,
    });
    expect(parseCssColor("rgb(13 17 23)")).toEqual({
      r: 13,
      g: 17,
      b: 23,
      a: 1,
    });
    expect(parseCssColor("rgb(13 17 23 / 50%)")?.a).toBe(0.5);
    expect(parseCssColor("rgba(0, 0, 0, 0)")).toEqual({
      r: 0,
      g: 0,
      b: 0,
      a: 0,
    });
  });

  it("parses the named colors the callers rely on and rejects the rest", () => {
    expect(parseCssColor("black")).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseCssColor("white")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseCssColor("transparent")?.a).toBe(0);
    expect(parseCssColor("rebeccapurple")).toBeNull();
    expect(parseCssColor("")).toBeNull();
  });
});

describe("relativeLuminance / isDarkColor", () => {
  it("lands dark themes near 0 and light themes near 1", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("rgb(13, 17, 23)")).toBeLessThan(0.01); // github-dark
    expect(relativeLuminance("#ffffff")).toBeGreaterThan(0.9);
  });

  it("classifies the dark/light page backgrounds unambiguously", () => {
    expect(isDarkColor("rgb(13, 17, 23)")).toBe(true); // github-dark
    expect(isDarkColor("#2e3440")).toBe(true); // nord
    expect(isDarkColor("#272822")).toBe(true); // monokai
    expect(isDarkColor("#ffffff")).toBe(false); // printer-friendly
    expect(isDarkColor("rgb(255, 255, 255)")).toBe(false);
  });

  it("never warns on an unparseable color", () => {
    expect(isDarkColor("var(--bg)")).toBe(false);
    expect(isDarkColor("")).toBe(false);
  });
});

describe("resolveViewerPageFill", () => {
  it("prefers the viewer content background, then body, then white", () => {
    const viewer = document.createElement("div");
    viewer.style.backgroundColor = "rgb(13, 17, 23)";
    document.body.appendChild(viewer);
    expect(resolveViewerPageFill(viewer)).toBe("rgb(13, 17, 23)");

    // Transparent content background → the body's.
    const plain = document.createElement("div");
    document.body.appendChild(plain);
    document.body.style.backgroundColor = "rgb(1, 2, 3)";
    expect(resolveViewerPageFill(plain)).toBe("rgb(1, 2, 3)");

    // Neither paints → white.
    document.body.style.backgroundColor = "";
    expect(resolveViewerPageFill(plain)).toBe("#ffffff");
  });
});

describe("isTransparentColor", () => {
  it("matches the typst/inline semantics", () => {
    expect(isTransparentColor("")).toBe(true);
    expect(isTransparentColor("transparent")).toBe(true);
    expect(isTransparentColor("rgba(0, 0, 0, 0)")).toBe(true);
    expect(isTransparentColor("rgba(0,0,0,0)")).toBe(true);
    expect(isTransparentColor("rgb(0, 0, 0)")).toBe(false);
    expect(isTransparentColor("#ffffff")).toBe(false);
  });
});
