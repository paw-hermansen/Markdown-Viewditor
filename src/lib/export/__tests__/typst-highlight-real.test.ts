import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { renderCodeBlock } from "../typst/highlight";
import { createBuildContext } from "../typst/context";
import { loadHljsLanguages } from "$lib/highlight/load";
import { setPrettyMode } from "$lib/highlight/pretty/mode";

beforeAll(async () => {
  await loadHljsLanguages();
});

afterEach(() => {
  setPrettyMode("off");
});

const ctx = createBuildContext({
  hljsColors: {
    "hljs-comment": "#6a737d",
    "hljs-string": "#032f62",
    "hljs-type": "#d73a49",
    "hljs-operator": "#005cc5",
  },
});

describe("renderCodeBlock with real highlight.js", () => {
  it("applies pretty symbols and keeps string literals' whitespace exact", () => {
    setPrettyMode("names+operators");
    const code = [
      "-- Nat -> Nat",
      'def s := "  Nat ->  Nat  "',
      "    x : Nat -> Nat",
    ].join("\n");
    const out = renderCodeBlock(code, "lean4", ctx);
    expect(out).toContain('#"ℕ"');
    expect(out).toContain('#"→"');
    expect(out).not.toContain('#"Nat"');
    expect(out).toContain('#"-- Nat -> Nat"');
    expect(out).toContain(
      '#text(fill: rgb("#032f62"))[#"\\"  Nat ->  Nat  \\""]',
    );
    expect(out).toContain('#"    "');
    expect(out).toContain("#linebreak()");
    expect(out).toContain('#text(fill: rgb("#d73a49"))[#"ℕ"]');
    expect(out).toContain('#text(fill: rgb("#005cc5"))[#"→"]');
    expect(out).toContain('#text(fill: rgb("#6a737d"))[#"-- Nat -> Nat"]');
  });

  it("leaves source code untouched in off mode", () => {
    setPrettyMode("off");
    const code = "x : Nat -> Nat";
    const out = renderCodeBlock(code, "lean4", ctx);
    expect(out).toContain('#"Nat"');
    expect(out).not.toContain("ℕ");
    expect(out).not.toContain("→");
  });
});
