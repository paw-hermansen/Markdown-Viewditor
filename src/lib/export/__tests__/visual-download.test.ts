// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  writeExportFile: vi.fn(),
  renderVisualPng: vi.fn(),
  fileState: { currentFile: null as string | null },
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ save: mocks.save }));
vi.mock("../save", () => ({ writeExportFile: mocks.writeExportFile }));
vi.mock("../visual-png", () => ({ renderVisualPng: mocks.renderVisualPng }));
vi.mock("$lib/stores/file.svelte", () => ({ fileState: mocks.fileState }));

import {
  VISUAL_PNG_FILTER,
  sampleVisualTheme,
  saveVisualPngFile,
  suggestedVisualPngName,
} from "../visual-download";
import type { VisualSource } from "$lib/utils/visual-source";

const MERMAID: VisualSource = {
  id: 0,
  kind: "mermaid",
  source: "graph LR\n A-->B",
  options: { align: "center" },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fileState.currentFile = "/docs/notes.md";
  document.body.innerHTML = "";
});

describe("sampleVisualTheme", () => {
  it("samples the block ink and the viewer content background", () => {
    document.body.innerHTML = `
      <div id="viewer-content" style="background-color: rgb(4, 5, 6)">
        <div id="viewer-container" style="background-color: rgb(9, 8, 7)">
          <p id="math" class="katex-block" style="color: rgb(1, 2, 3)">x</p>
        </div>
      </div>`;
    const math = document.getElementById("math") as HTMLElement;
    const container = document.getElementById("viewer-container");
    expect(sampleVisualTheme(math, container)).toEqual({
      inkColor: "rgb(1, 2, 3)",
      backgroundColor: "rgb(4, 5, 6)",
    });
  });

  it("falls back to the container and then --viewer-bg", () => {
    document.body.innerHTML = `
      <div id="viewer-content" style="background-color: transparent">
        <div id="viewer-container" style="background-color: rgb(9, 8, 7)">
          <p id="math" style="color: rgb(1, 2, 3)">x</p>
        </div>
      </div>`;
    const math = document.getElementById("math") as HTMLElement;
    const container = document.getElementById("viewer-container");
    expect(sampleVisualTheme(math, container).backgroundColor).toBe(
      "rgb(9, 8, 7)",
    );

    (
      document.getElementById("viewer-container") as HTMLElement
    ).style.background = "transparent";
    (
      document.getElementById("viewer-content") as HTMLElement
    ).style.setProperty("--viewer-bg", "rgb(20, 21, 22)");
    expect(sampleVisualTheme(math, container).backgroundColor).toBe(
      "rgb(20, 21, 22)",
    );
  });

  it("always returns usable fallback colours", () => {
    document.body.innerHTML = `<p id="math">x</p>`;
    const math = document.getElementById("math") as HTMLElement;
    const colors = sampleVisualTheme(math, null);
    expect(colors.inkColor).toBeTruthy();
    expect(colors.backgroundColor).toBe("#ffffff");
  });
});

describe("suggestedVisualPngName", () => {
  it("builds <document>-<kind> and falls back to Untitled", () => {
    expect(suggestedVisualPngName(MERMAID, "/docs/my notes.md")).toBe(
      "my notes-mermaid",
    );
    expect(suggestedVisualPngName(MERMAID, null)).toBe("Untitled-mermaid");
  });
});

describe("saveVisualPngFile", () => {
  const colors = {
    inkColor: "rgb(1, 2, 3)",
    backgroundColor: "rgb(4, 5, 6)",
  };
  const png = new Uint8Array([137, 80, 78, 71]);

  it("prompts in the document folder, renders and writes the PNG", async () => {
    mocks.save.mockResolvedValue("/docs/notes-mermaid.png");
    mocks.renderVisualPng.mockResolvedValue(png);
    mocks.writeExportFile.mockResolvedValue(undefined);

    const result = await saveVisualPngFile(
      MERMAID,
      { resolution: 3, transparent: false },
      colors,
    );
    expect(mocks.save).toHaveBeenCalledWith({
      defaultPath: "/docs/notes-mermaid.png",
      filters: [VISUAL_PNG_FILTER],
    });
    expect(VISUAL_PNG_FILTER).toEqual({
      name: "PNG image",
      extensions: ["png"],
    });
    expect(mocks.renderVisualPng).toHaveBeenCalledWith(MERMAID, {
      resolution: 3,
      transparent: false,
      inkColor: "rgb(1, 2, 3)",
      backgroundColor: "rgb(4, 5, 6)",
    });
    expect(mocks.writeExportFile).toHaveBeenCalledWith(
      "/docs/notes-mermaid.png",
      png,
    );
    expect(result).toEqual({ savedPath: "/docs/notes-mermaid.png" });
  });

  it("does nothing when the Save dialog is cancelled", async () => {
    mocks.save.mockResolvedValue(null);
    const result = await saveVisualPngFile(
      MERMAID,
      { resolution: 2, transparent: true },
      colors,
    );
    expect(result).toBeNull();
    expect(mocks.renderVisualPng).not.toHaveBeenCalled();
    expect(mocks.writeExportFile).not.toHaveBeenCalled();
  });

  it("propagates render and write failures", async () => {
    mocks.save.mockResolvedValue("/docs/notes-mermaid.png");
    mocks.renderVisualPng.mockRejectedValue(new Error("too large"));
    await expect(
      saveVisualPngFile(MERMAID, { resolution: 4, transparent: false }, colors),
    ).rejects.toThrow("too large");
    expect(mocks.writeExportFile).not.toHaveBeenCalled();
  });

  it("uses Untitled when the document has no path", async () => {
    mocks.fileState.currentFile = null;
    mocks.save.mockResolvedValue(null);
    await saveVisualPngFile(
      MERMAID,
      { resolution: 2, transparent: false },
      colors,
    );
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: "Untitled-mermaid.png" }),
    );
  });
});
