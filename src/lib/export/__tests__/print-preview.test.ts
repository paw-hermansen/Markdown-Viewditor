import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/path", () => ({
  cacheDir: vi.fn(async () => "/cache"),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openPath: vi.fn() }));
vi.mock("../exporters/typst-pdf", () => ({ compileTypstPdfToPath: vi.fn() }));

import { printPreview, openPrintPreview } from "../print-preview";

const SAVE_PATH = "/cache/markdown-viewditor/print-preview-1.pdf";

describe("printPreview", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(openPath).mockReset();
    vi.mocked(openPath).mockResolvedValue(undefined);
  });

  it("resolves 'printed' when the dialog completes", async () => {
    vi.mocked(invoke).mockResolvedValue("printed");

    const outcome = await printPreview(SAVE_PATH);

    expect(outcome).toBe("printed");
    expect(invoke).toHaveBeenCalledWith("print_pdf", { path: SAVE_PATH });
    expect(openPath).not.toHaveBeenCalled();
  });

  it("resolves 'opened' without opening the viewer (Windows fire-and-forget)", async () => {
    vi.mocked(invoke).mockResolvedValue("opened");

    const outcome = await printPreview(SAVE_PATH);

    expect(outcome).toBe("opened");
    expect(openPath).not.toHaveBeenCalled();
  });

  it("resolves 'cancelled' on user dismissal — never falls back to the viewer", async () => {
    vi.mocked(invoke).mockResolvedValue("cancelled");

    const outcome = await printPreview(SAVE_PATH);

    // Cancel is the user's decision (plan §3): no viewer, no fallback.
    expect(outcome).toBe("cancelled");
    expect(openPath).not.toHaveBeenCalled();
  });

  it("falls back to the system viewer when the dialog is unavailable", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("dialog unavailable"));

    const outcome = await printPreview(SAVE_PATH);

    // The fallback contract (plan §3): a dialog error opens the PDF in the
    // system viewer instead of dead-ending the print.
    expect(outcome).toBe("fallback");
    expect(openPath).toHaveBeenCalledWith(SAVE_PATH);
  });

  it("surfaces the error when even the fallback fails", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("dialog unavailable"));
    vi.mocked(openPath).mockRejectedValue(new Error("no viewer"));

    await expect(printPreview(SAVE_PATH)).rejects.toThrow("no viewer");
  });
});

describe("openPrintPreview", () => {
  beforeEach(() => {
    vi.mocked(openPath).mockReset();
    vi.mocked(openPath).mockResolvedValue(undefined);
  });

  it("opens the preview path with the system handler", async () => {
    await openPrintPreview(SAVE_PATH);
    expect(openPath).toHaveBeenCalledWith(SAVE_PATH);
  });
});
