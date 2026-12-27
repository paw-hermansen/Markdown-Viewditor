import { afterEach, describe, expect, it, vi } from "vitest";

// renderMarkdown -> markdown-it's local-image plugin calls `convertFileSrc`.
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { renderMarkdown } from "../markdown";
import { decodeHtmlEntities } from "../escape";
import { setPrettyMode } from "$lib/highlight/pretty/mode";

function visibleText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ""));
}

const LEAN = [
  "```lean4",
  "-- Nat ->",
  'def s := "Nat ->"',
  "x : Nat := 1 <= 2",
  "y : Nat -> Nat",
  "```",
].join("\n");

afterEach(() => {
  setPrettyMode("off");
});

describe("pretty symbols in rendered HTML", () => {
  it("substitutes names in lean4 code with the names mode", async () => {
    setPrettyMode("names");
    const { html } = await renderMarkdown(LEAN);
    expect(html).toContain("language-lean4");
    const text = visibleText(html);
    expect(text).toContain("ℕ");
    expect(text).not.toContain("x : Nat");
    // Operators stay source in names-only mode.
    expect(text).not.toContain("→");
    expect(text).toContain("Nat ->");
    // Comments and strings keep their source forms.
    expect(text).toContain("-- Nat ->");
    expect(text).toContain('"Nat ->"');
  });

  it("substitutes names and operators, protecting comments and strings", async () => {
    setPrettyMode("names+operators");
    const { html } = await renderMarkdown(LEAN);
    const text = visibleText(html);
    expect(text).toContain("ℕ");
    expect(text).toContain("→");
    expect(text).toContain("≤");
    expect(text).toContain("-- Nat ->");
    expect(text).toContain('"Nat ->"');
    expect(text).not.toContain("-- ℕ");
    expect(text).not.toContain('"ℕ');
  });

  it("removes Nat from simple lean4 code in names mode", async () => {
    setPrettyMode("names");
    const { html } = await renderMarkdown("```lean4\nx : Nat\n```");
    const text = visibleText(html);
    expect(text).toContain("ℕ");
    expect(text).not.toContain("Nat");
  });

  it("substitutes the full operator set only in names+operators mode", async () => {
    setPrettyMode("names+operators");
    const { html } = await renderMarkdown(
      "```lean4\na -> b\n1 <= 2\n3 >= 4\nx != y\n```",
    );
    const text = visibleText(html);
    expect(text).toContain("→");
    expect(text).toContain("≤");
    expect(text).toContain("≥");
    expect(text).toContain("≠");
  });

  it("emits source code unchanged when pretty mode is off", async () => {
    setPrettyMode("off");
    const { html } = await renderMarkdown(LEAN);
    const text = visibleText(html);
    expect(text).toContain("Nat");
    expect(text).toContain("->");
    expect(text).not.toContain("ℕ");
    expect(text).not.toContain("→");
  });

  it("leaves lean4 {source} unprettified regardless of global mode", async () => {
    setPrettyMode("names+operators");
    const sourceOnly = await renderMarkdown(
      "```lean4 {source}\nx : Nat -> Nat\n```",
    );
    expect(sourceOnly.html).toContain("language-lean4");
    const sourceText = visibleText(sourceOnly.html);
    expect(sourceText).toContain("x : Nat -> Nat");
    expect(sourceText).not.toContain("ℕ");
    expect(sourceText).not.toContain("→");

    const normal = await renderMarkdown("```lean4\nx : Nat -> Nat\n```");
    const normalText = visibleText(normal.html);
    expect(normalText).toContain("ℕ");
    expect(normalText).toContain("→");
  });

  it("keeps {source} fences as source code in rendered HTML", async () => {
    setPrettyMode("names+operators");
    const { html } = await renderMarkdown(
      "```mermaid {source}\nflowchart TD\n  a --> b\n```",
    );
    expect(html).toContain("language-mermaid");
    expect(html).not.toContain("mermaid-block");
    expect(visibleText(html)).toContain("flowchart TD");
  });
});
