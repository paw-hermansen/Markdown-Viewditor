import { describe, expect, it } from "vitest";
import {
  DEFAULT_PDF_STYLE,
  isPdfStyleValue,
  usesNeutralStyle,
} from "../output-style";

describe("isPdfStyleValue", () => {
  it("accepts the documented values only", () => {
    expect(isPdfStyleValue("theme")).toBe(true);
    expect(isPdfStyleValue("neutral-dark")).toBe(true);
    expect(isPdfStyleValue("neutral-always")).toBe(true);
    expect(isPdfStyleValue("dark")).toBe(false);
    expect(isPdfStyleValue(undefined)).toBe(false);
  });
});

describe("usesNeutralStyle", () => {
  it("resolves each policy for dark and light backgrounds", () => {
    // "theme" never neutralizes.
    expect(usesNeutralStyle("theme", true)).toBe(false);
    expect(usesNeutralStyle("theme", false)).toBe(false);
    // "neutral-dark" (the default policy) neutralizes dark output only.
    expect(usesNeutralStyle("neutral-dark", true)).toBe(true);
    expect(usesNeutralStyle("neutral-dark", false)).toBe(false);
    // "neutral-always" neutralizes everything.
    expect(usesNeutralStyle("neutral-always", true)).toBe(true);
    expect(usesNeutralStyle("neutral-always", false)).toBe(true);
  });

  it("falls back to the default policy on unknown values", () => {
    // The default policy is "neutral-dark": dark backgrounds neutralize.
    expect(DEFAULT_PDF_STYLE).toBe("neutral-dark");
    expect(usesNeutralStyle(undefined, true)).toBe(true);
    expect(usesNeutralStyle("bogus", true)).toBe(true);
    expect(usesNeutralStyle(42, true)).toBe(true);
    expect(usesNeutralStyle(42, false)).toBe(false);
  });
});
