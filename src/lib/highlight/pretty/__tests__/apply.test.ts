// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";

import {
  applyPrettyText,
  applyPrettyToCodeBlocks,
  classedRuns,
  prettyRulesFor,
} from "../apply";
import { hljsToSpans, HLJS_COLORS } from "$lib/export/highlight";
import { loadHljsLanguages } from "$lib/highlight/load";

// The app loads the grammar registry before any of these paths run
// (`initMarkdownIt`); the unit tests must do the same.
beforeAll(async () => {
  await loadHljsLanguages();
});

describe("pretty symbols (class-guided substitution)", () => {
  it("substitutes names in type/keyword spans", () => {
    expect(applyPrettyText("lean4", "Nat", ["hljs-type"], "names")).toBe("ℕ");
    expect(applyPrettyText("lean4", "And", ["hljs-keyword"], "names")).toBe(
      "∧",
    );
    expect(
      applyPrettyText("lean4", "Complex", ["hljs-type"], "names+operators"),
    ).toBe("ℂ");
  });

  it("substitutes operators in operator spans and unstyled code runs", () => {
    expect(
      applyPrettyText("lean4", "->", ["hljs-operator"], "names+operators"),
    ).toBe("→");
    expect(applyPrettyText("lean4", "<=", [], "names+operators")).toBe("≤");
    expect(applyPrettyText("lean4", "1 <= 2", [], "names+operators")).toBe(
      "1 ≤ 2",
    );
    // names never substitute in unstyled runs
    expect(applyPrettyText("lean4", "Nat", [], "names")).toBe("Nat");
  });

  it("never touches comments, strings or meta", () => {
    expect(
      applyPrettyText(
        "lean4",
        "-- Nat -> Nat",
        ["hljs-comment"],
        "names+operators",
      ),
    ).toBe("-- Nat -> Nat");
    expect(
      applyPrettyText(
        "lean4",
        '"Nat -> Nat"',
        ["hljs-string"],
        "names+operators",
      ),
    ).toBe('"Nat -> Nat"');
  });

  it("respects whole words and the mode switch", () => {
    expect(applyPrettyText("lean4", "NatExpr", ["hljs-type"], "names")).toBe(
      "NatExpr",
    );
    expect(applyPrettyText("lean4", "Nat.succ", ["hljs-type"], "names")).toBe(
      "ℕ.succ",
    );
    expect(applyPrettyText("lean4", "Nat", ["hljs-type"], "off")).toBe("Nat");
    expect(applyPrettyText("lean4", "->", ["hljs-operator"], "names")).toBe(
      "->",
    );
  });

  it("only applies to languages with a table (Lean 4 and its alias)", () => {
    expect(prettyRulesFor("lean4")).not.toBeNull();
    expect(prettyRulesFor("lean")).not.toBeNull();
    expect(prettyRulesFor("python")).toBeNull();
    expect(applyPrettyText("python", "Nat", ["hljs-type"], "names")).toBe(
      "Nat",
    );
  });

  it("partitions highlighted code into classed runs", () => {
    const runs = classedRuns("-- Nat\nx : Nat", "lean4");
    expect(runs.map((r) => r.text).join("")).toBe("-- Nat\nx : Nat");
    expect(
      runs.find((r) => r.text.includes("Nat") && r.text.startsWith("--"))
        ?.classes,
    ).toContain("hljs-comment");
  });

  it("exports the substituted form with unchanged colours", () => {
    const spans = hljsToSpans("x : Nat", "lean4", HLJS_COLORS, "names");
    const nat = spans.find((s) => s.text === "ℕ");
    expect(nat).toBeDefined();
    expect(nat?.color).toBe(HLJS_COLORS["hljs-type"]);
    // mode off is byte-identical to the untouched pipeline
    const plain = hljsToSpans("x : Nat", "lean4", HLJS_COLORS, "off");
    expect(plain.find((s) => s.text === "Nat")).toBeDefined();
    const comment = hljsToSpans(
      "-- Nat",
      "lean4",
      HLJS_COLORS,
      "names+operators",
    );
    expect(comment.find((s) => s.text.includes("Nat"))).toBeDefined();
    expect(comment.find((s) => s.text === "ℕ")).toBeUndefined();
  });

  it("substitutes the rendered code blocks in the DOM", () => {
    const root = document.createElement("div");
    root.innerHTML =
      '<pre><code class="hljs language-lean4">' +
      '<span class="hljs-type">Nat</span>' +
      '<span class="hljs-comment">-- Nat</span>' +
      ' <span class="hljs-operator">-></span> <span class="hljs-type">Nat</span>' +
      "</code></pre>";
    applyPrettyToCodeBlocks(root, "names+operators");
    const code = root.querySelector("code")!;
    expect(code.textContent).toBe("ℕ-- Nat → ℕ");
    const off = document.createElement("div");
    off.innerHTML =
      '<pre><code class="hljs language-lean4"><span class="hljs-type">Nat</span></code></pre>';
    applyPrettyToCodeBlocks(off, "off");
    expect(off.querySelector("code")!.textContent).toBe("Nat");
  });
});
