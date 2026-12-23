import { describe, expect, it } from "vitest";
import type Token from "markdown-it/lib/token.mjs";
import { findClosing } from "../token-utils";

function tokens(...types: string[]): Token[] {
  return types.map((type) => ({ type }) as Token);
}

describe("findClosing", () => {
  it("finds the matching close, balancing nested pairs", () => {
    const t = tokens(
      "list_item_open",
      "paragraph_open",
      "paragraph_close",
      "list_item_open",
      "list_item_close",
      "list_item_close",
      "list_item_open",
    );
    expect(findClosing(t, 0, "list_item_close")).toBe(5);
    expect(findClosing(t, 3, "list_item_close")).toBe(4);
  });

  it("returns -1 when nothing closes the token", () => {
    const t = tokens("table_open", "tr_open", "tr_close");
    expect(findClosing(t, 0, "table_close")).toBe(-1);
  });
});
