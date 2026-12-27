// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("../svg-rasterize", () => ({
  rasterizeSvg: vi.fn(async () => new Uint8Array([1, 2, 3])),
}));
vi.mock("../math-render", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../math-render")>()),
  renderMathToPng: vi.fn(async () => ({
    png: new Uint8Array([1, 2, 3]),
    widthPx: 32,
    heightPx: 16,
  })),
}));

import { getDocumentXml } from "./docx-harness";
import { loadHljsLanguages } from "$lib/highlight/load";
import { setPrettyMode } from "$lib/highlight/pretty/mode";

const LEAN = [
  "-- Nat ->",
  'def s := "Nat ->"',
  "x : Nat -> Nat",
  "y : Nat := 1 <= 2",
].join("\n");

beforeAll(async () => {
  await loadHljsLanguages();
});

afterEach(() => {
  setPrettyMode("off");
});

describe("DOCX real highlight.js fixtures", () => {
  it("applies pretty names in names mode with expected colors", async () => {
    setPrettyMode("names");
    const xml = await getDocumentXml("```lean4\n" + LEAN + "\n```");
    expect(xml).toContain("ℕ");
    expect(xml).not.toContain("→");
    expect(xml).not.toContain("≤");
    expect(xml).not.toContain(">Nat<");
    expect(xml).toContain("-- Nat -&gt;");
    expect(xml).toContain("&quot;Nat -&gt;&quot;");
    expect(xml).toMatch(
      /<w:r><w:rPr><w:color w:val="d73a49"\/><\/w:rPr><w:t xml:space="preserve">ℕ<\/w:t><\/w:r>/,
    );
    expect(xml).toContain('<w:color w:val="6a737d"/>');
    expect(xml).toContain('<w:color w:val="032f62"/>');
  });

  it("applies pretty names+operators with the operator color", async () => {
    setPrettyMode("names+operators");
    const xml = await getDocumentXml("```lean4\n" + LEAN + "\n```");
    expect(xml).toContain("ℕ");
    expect(xml).toContain("→");
    expect(xml).toContain("≤");
    expect(xml).not.toContain(">Nat<");
    expect(xml).toContain("-- Nat -&gt;");
    expect(xml).toContain("&quot;Nat -&gt;&quot;");
    expect(xml).toMatch(
      /<w:r><w:rPr><w:color w:val="d73a49"\/><\/w:rPr><w:t xml:space="preserve">ℕ<\/w:t><\/w:r>/,
    );
    expect(xml).toMatch(
      /<w:r><w:rPr><w:color w:val="005cc5"\/><\/w:rPr><w:t xml:space="preserve">→<\/w:t><\/w:r>/,
    );
    // The Lean grammar leaves `<=` unstyled; pretty substitution still
    // applies it in the unstyled code run (no operator color).
    expect(xml).toContain(" ≤ ");
    expect(xml).toContain('<w:color w:val="6a737d"/>');
    expect(xml).toContain('<w:color w:val="032f62"/>');
  });
});
