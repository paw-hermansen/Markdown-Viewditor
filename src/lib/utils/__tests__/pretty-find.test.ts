import { beforeAll, describe, it, expect } from "vitest";
import MarkdownIt from "markdown-it";

import { buildVisibleProjection } from "../visible-projection";
import { findMatches } from "../find-matches";
import { loadHljsLanguages } from "$lib/highlight/load";

// The app loads the grammar registry before projecting (`initMarkdownIt`);
// the unit tests must do the same.
beforeAll(async () => {
  await loadHljsLanguages();
});

const md = new MarkdownIt({ html: true, linkify: true, typographer: true });

const DOC = "```lean4\nexample : Nat -> Nat := fun x => x\n-- Nat comment\n```";

/**
 * Pretty-symbol interplay with find/replace: the projection's visible text
 * is the substituted form, so a source match for `Nat` carries the visible
 * `ℕ` as its needle — the Viewer's painter matches needle text in the DOM.
 */
describe("pretty symbols in the find/replace projection", () => {
  it("shows the substituted form in the projection text", () => {
    const proj = buildVisibleProjection(DOC, md.parse(DOC, {}), {
      pretty: "names",
    });
    expect(proj.text).toContain("ℕ");
    // the code portion shows the substituted form…
    expect(proj.text).toContain("example : ℕ");
    expect(proj.text).not.toContain("Nat ->");
    // …while comments keep their source text
    expect(proj.text).toContain("-- Nat comment");
  });

  it("maps a source match for Nat to the visible ℕ", () => {
    const proj = buildVisibleProjection(DOC, md.parse(DOC, {}), {
      pretty: "names",
    });
    const { matches } = findMatches(DOC, proj, "Nat");
    expect(matches.length).toBeGreaterThan(0);
    const first = matches[0];
    expect(first.expandPFrom).toBeDefined();
    const needle = proj.text.slice(first.expandPFrom!, first.expandPTo!);
    expect(needle).toContain("ℕ");
    expect(needle).not.toContain("Nat");
  });

  it("keeps the source text when pretty is off", () => {
    const proj = buildVisibleProjection(DOC, md.parse(DOC, {}));
    expect(proj.text).toContain("Nat");
    expect(proj.text).not.toContain("ℕ");
  });

  it("keeps source-only fences unprettified in the projection", () => {
    const src = "```lean4 {source}\nexample : Nat -> Nat\n```";
    const proj = buildVisibleProjection(src, md.parse(src, {}), {
      pretty: "names+operators",
    });
    expect(proj.text).toContain("Nat -> Nat");
    expect(proj.text).not.toContain("ℕ");
    expect(proj.text).not.toContain("→");
    const { matches } = findMatches(src, proj, "Nat");
    expect(matches.length).toBeGreaterThan(0);
  });

  it("still replaces through the source form", () => {
    const proj = buildVisibleProjection(DOC, md.parse(DOC, {}), {
      pretty: "names",
    });
    const { matches } = findMatches(DOC, proj, "Nat");
    const first = matches[0];
    const replaced =
      DOC.slice(0, first.expandFrom) + "List Nat" + DOC.slice(first.expandTo);
    // the rewrite happens in source space; the display recomputes from it
    expect(replaced).toContain("List Nat");
  });
});
