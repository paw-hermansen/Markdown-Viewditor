import { describe, it, expect } from "vitest";
import { parseTaskMarker, toggleTaskMarker } from "$lib/utils/task-toggle";

describe("parseTaskMarker", () => {
  it("parses unchecked and checked markers", () => {
    expect(parseTaskMarker("- [ ] task")).toEqual({ checked: false, index: 3 });
    expect(parseTaskMarker("- [x] task")).toEqual({ checked: true, index: 3 });
    expect(parseTaskMarker("- [X] task")).toEqual({ checked: true, index: 3 });
  });

  it("finds the state character past indent, bullet style and blockquote prefix", () => {
    expect(parseTaskMarker("  * [ ] indented")).toEqual({
      checked: false,
      index: 5,
    });
    expect(parseTaskMarker("1. [x] ordered")).toEqual({
      checked: true,
      index: 4,
    });
    expect(parseTaskMarker("12) [ ] ordered paren")).toEqual({
      checked: false,
      index: 5,
    });
    expect(parseTaskMarker("> - [x] quoted")).toEqual({
      checked: true,
      index: 5,
    });
    expect(parseTaskMarker("> > - [ ] double quote")).toEqual({
      checked: false,
      index: 7,
    });
    expect(parseTaskMarker("-   [ ] wide gap")).toEqual({
      checked: false,
      index: 5,
    });
    expect(parseTaskMarker("- [ ]\ttab after")).toEqual({
      checked: false,
      index: 3,
    });
  });

  it("accepts a marker at the end of the line", () => {
    expect(parseTaskMarker("- [x]")).toEqual({ checked: true, index: 3 });
  });

  it("rejects lines that are not task-list items", () => {
    for (const line of [
      "",
      "plain text",
      "- plain item",
      "- [ ]missing gap",
      "- [y] bad state",
      "-[] no gap after bullet",
      "- [maybe] text",
      "para [x] not a list item",
    ]) {
      expect(parseTaskMarker(line)).toBeNull();
    }
  });
});

describe("toggleTaskMarker", () => {
  it("checks and unchecks, writing lowercase x", () => {
    expect(toggleTaskMarker("- [ ] task")).toBe("- [x] task");
    expect(toggleTaskMarker("- [x] task")).toBe("- [ ] task");
    expect(toggleTaskMarker("- [X] task")).toBe("- [ ] task");
  });

  it("preserves indent, bullet style, blockquote prefix and text", () => {
    expect(toggleTaskMarker("  * [ ] indented")).toBe("  * [x] indented");
    expect(toggleTaskMarker("1. [x] ordered")).toBe("1. [ ] ordered");
    expect(toggleTaskMarker("> - [ ] quoted")).toBe("> - [x] quoted");
  });

  it("changes only the state character", () => {
    const line = "- [ ] task with [brackets] and - [x] inside";
    expect(toggleTaskMarker(line)).toBe(
      "- [x] task with [brackets] and - [x] inside",
    );
  });

  it("returns null for lines without a task marker", () => {
    expect(toggleTaskMarker("# heading")).toBeNull();
    expect(toggleTaskMarker("- [ ]missing gap")).toBeNull();
  });
});
