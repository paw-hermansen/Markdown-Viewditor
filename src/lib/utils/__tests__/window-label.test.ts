import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockGetCurrentWindow } = vi.hoisted(() => ({
  mockGetCurrentWindow: vi.fn(),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: mockGetCurrentWindow,
}));

import { currentWindowLabel } from "../window-label";

describe("currentWindowLabel", () => {
  beforeEach(() => {
    mockGetCurrentWindow.mockReset();
  });

  it("returns the webview's own label", () => {
    mockGetCurrentWindow.mockReturnValue({ label: "doc-3" });

    expect(currentWindowLabel()).toBe("doc-3");
  });

  it("returns null for a window whose label is empty", () => {
    mockGetCurrentWindow.mockReturnValue({ label: "" });

    expect(currentWindowLabel()).toBeNull();
  });

  it("returns null instead of guessing main when the label cannot be read", () => {
    mockGetCurrentWindow.mockImplementation(() => {
      throw new TypeError(
        "Cannot read properties of undefined (reading 'currentWindow')",
      );
    });

    // The settings store relies on this: a guessed "main" here is how a
    // doc-N window would write its session over main's.
    expect(currentWindowLabel()).toBeNull();
  });
});
