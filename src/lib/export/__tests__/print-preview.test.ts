import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/path", () => ({
  cacheDir: vi.fn(async () => "/cache"),
}));
vi.mock("../exporters/typst-pdf", () => ({ compileTypstPdfToPath: vi.fn() }));

import { printPreview, openPrintPreview } from "../print-preview";

const SAVE_PATH = "/cache/markdown-viewditor/print-preview-1.pdf";

/** Routes the two commands the module invokes. */
function mockInvoke(handlers: {
  print_pdf?: () => Promise<unknown>;
  open_with_default_app?: () => Promise<unknown>;
}) {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    const handler = handlers[cmd as keyof typeof handlers];
    if (!handler) throw new Error(`unexpected invoke: ${cmd}`);
    return handler();
  });
}

describe("printPreview", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("resolves 'printed' when the dialog completes", async () => {
    mockInvoke({ print_pdf: async () => "printed" });

    const outcome = await printPreview(SAVE_PATH);

    expect(outcome).toBe("printed");
    expect(invoke).toHaveBeenCalledWith("print_pdf", { path: SAVE_PATH });
    expect(invoke).not.toHaveBeenCalledWith("open_with_default_app", {
      path: SAVE_PATH,
    });
  });

  it("resolves 'opened' without opening the viewer (Windows fire-and-forget)", async () => {
    mockInvoke({ print_pdf: async () => "opened" });

    const outcome = await printPreview(SAVE_PATH);

    expect(outcome).toBe("opened");
    expect(invoke).not.toHaveBeenCalledWith("open_with_default_app", {
      path: SAVE_PATH,
    });
  });

  it("resolves 'cancelled' on user dismissal — never falls back to the viewer", async () => {
    mockInvoke({ print_pdf: async () => "cancelled" });

    const outcome = await printPreview(SAVE_PATH);

    // Cancel is the user's decision (plan §3): no viewer, no fallback.
    expect(outcome).toBe("cancelled");
    expect(invoke).not.toHaveBeenCalledWith("open_with_default_app", {
      path: SAVE_PATH,
    });
  });

  it("falls back to the system viewer when the dialog is unavailable", async () => {
    mockInvoke({
      print_pdf: async () => {
        throw new Error("dialog unavailable");
      },
      open_with_default_app: async () => undefined,
    });

    const outcome = await printPreview(SAVE_PATH);

    // The fallback contract (plan §3): a dialog error opens the PDF in the
    // system viewer instead of dead-ending the print.
    expect(outcome).toBe("fallback");
    expect(invoke).toHaveBeenCalledWith("open_with_default_app", {
      path: SAVE_PATH,
    });
  });

  it("surfaces the error with the file path when even the fallback fails", async () => {
    mockInvoke({
      print_pdf: async () => {
        throw new Error("dialog unavailable");
      },
      open_with_default_app: async () => {
        throw new Error("no viewer");
      },
    });

    // Never dead-end silently: the error names where the PDF is.
    await expect(printPreview(SAVE_PATH)).rejects.toThrow(
      `the PDF is at ${SAVE_PATH}`,
    );
    await expect(printPreview(SAVE_PATH)).rejects.toThrow("no viewer");
  });
});

describe("openPrintPreview", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("opens the preview path with the system handler", async () => {
    mockInvoke({ open_with_default_app: async () => undefined });

    await openPrintPreview(SAVE_PATH);
    expect(invoke).toHaveBeenCalledWith("open_with_default_app", {
      path: SAVE_PATH,
    });
  });

  it("wraps a failed open with the file path", async () => {
    mockInvoke({
      open_with_default_app: async () => {
        throw new Error("no handler registered");
      },
    });

    await expect(openPrintPreview(SAVE_PATH)).rejects.toThrow(
      `Couldn't open a PDF viewer — the PDF is at ${SAVE_PATH}`,
    );
  });
});
