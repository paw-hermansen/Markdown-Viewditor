import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/path", () => ({
  cacheDir: vi.fn(async () => "/cache"),
}));
vi.mock("../exporters/typst-pdf", () => ({ compileTypstPdfToPath: vi.fn() }));

import { printPreview } from "../print-preview";

const SAVE_PATH = "/cache/markdown-viewditor/print-preview-1.pdf";

describe("printPreview", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("resolves 'printed' when the dialog completes", async () => {
    vi.mocked(invoke).mockResolvedValue("printed");

    const outcome = await printPreview(SAVE_PATH);

    expect(outcome).toBe("printed");
    expect(invoke).toHaveBeenCalledWith("print_pdf", { path: SAVE_PATH });
  });

  it("resolves 'opened' (Windows fire-and-forget, resolves at dialog open)", async () => {
    vi.mocked(invoke).mockResolvedValue("opened");

    expect(await printPreview(SAVE_PATH)).toBe("opened");
  });

  it("resolves 'cancelled' on user dismissal", async () => {
    vi.mocked(invoke).mockResolvedValue("cancelled");

    // Cancel is the user's decision (plan §3): an outcome of its own.
    expect(await printPreview(SAVE_PATH)).toBe("cancelled");
  });

  it("passes the Windows/mobile viewer fallback through as 'fallback'", async () => {
    vi.mocked(invoke).mockResolvedValue("fallback");

    // The fallback decision lives Rust-side (plan §3): only Windows and
    // mobile produce it, and the frontend just maps the toast.
    expect(await printPreview(SAVE_PATH)).toBe("fallback");
  });

  it("rejects on error and never improvises an open", async () => {
    vi.mocked(invoke).mockRejectedValue(
      new Error("Unsupported: print dialog unavailable: no portal"),
    );

    // Linux/macOS policy (plan §3): a failed dialog is an honest warning —
    // no viewer, no path shown. The error carries the cause to the
    // caller's error surface; the preview is deleted Rust-side.
    await expect(printPreview(SAVE_PATH)).rejects.toThrow(
      "print dialog unavailable",
    );
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("print_pdf", { path: SAVE_PATH });
  });
});
