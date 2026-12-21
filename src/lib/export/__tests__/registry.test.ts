// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

vi.mock("@tauri-apps/plugin-dialog", () => ({
  save: vi.fn(),
}));

import {
  registerExporter,
  unregisterExporter,
  listExporters,
  getExporter,
  runExporter,
  ensureExporters,
} from "../registry.svelte";
import type { Exporter } from "../types";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";

describe("exporter registry", () => {
  it("register/list/unregister an exporter", () => {
    const fake: Exporter = {
      id: "test-fake",
      label: "Fake",
      dialogTitle: "Export Fake",
      themeKind: "viewer",
      filter: { name: "Fake", extensions: ["fake"] },
      export: vi.fn(async () => ({ warnings: [] })),
    };
    registerExporter(fake);
    expect(listExporters().some((e) => e.id === "test-fake")).toBe(true);
    const got = getExporter("test-fake");
    expect(got).toBeDefined();
    expect(got!.id).toBe("test-fake");
    expect(got!.label).toBe("Fake");
    unregisterExporter("test-fake");
    expect(getExporter("test-fake")).toBeUndefined();
  });

  it("every registered exporter declares dialog metadata and a save filter", async () => {
    await ensureExporters();
    const registered = listExporters();
    expect(registered.length).toBeGreaterThan(0);
    for (const exporter of registered) {
      expect(exporter.dialogTitle, exporter.id).toBeTruthy();
      expect(["viewer", "neutral"], exporter.id).toContain(exporter.themeKind);
      expect(exporter.filter.extensions.length, exporter.id).toBeGreaterThan(0);
    }
  });

  it("runExporter throws for an unknown id", async () => {
    await expect(
      runExporter("nope", {
        markdown: "",
        html: "",
        frontmatter: null,
        fileName: "x",
        tokens: [],
      }),
    ).rejects.toThrow("Unknown exporter: nope");
  });

  it("ensureExporters registers html and typst-pdf", async () => {
    await ensureExporters();
    const ids = listExporters().map((e) => e.id);
    expect(ids).toContain("html");
    expect(ids).toContain("typst-pdf");
  }, 15000);

  it("ensureExporters is safe to call concurrently and repeatedly", async () => {
    await Promise.all([ensureExporters(), ensureExporters()]);
    await ensureExporters();
    const ids = listExporters().map((e) => e.id);
    expect(ids).toEqual([...new Set(ids)]);
    for (const id of ["html", "html-bundle", "typst-pdf", "odt", "docx"]) {
      expect(ids).toContain(id);
    }
  }, 15000);
});

describe("html exporter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls save dialog and write_file with standalone HTML", async () => {
    await ensureExporters();
    const htmlExporter = getExporter("html")!;

    vi.mocked(save).mockResolvedValue("/tmp/out.html");
    vi.mocked(invoke).mockResolvedValue(undefined);

    const result = await htmlExporter.export({
      markdown: "# Hi",
      html: "<h1>Hi</h1>",
      frontmatter: null,
      fileName: "doc",
      tokens: [],
    });

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [{ name: "HTML", extensions: ["html", "htm"] }],
      }),
    );
    expect(invoke).toHaveBeenCalledWith("write_file", {
      path: "/tmp/out.html",
      content: expect.stringContaining("<!DOCTYPE html>"),
    });
    expect(result.savedPath).toBe("/tmp/out.html");
  });

  it("returns without writing when the save dialog is cancelled", async () => {
    vi.mocked(save).mockResolvedValue(null);
    const htmlExporter = getExporter("html")!;
    const result = await htmlExporter.export({
      markdown: "",
      html: "",
      frontmatter: null,
      fileName: "d",
      tokens: [],
    });
    expect(result.savedPath).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });
});
