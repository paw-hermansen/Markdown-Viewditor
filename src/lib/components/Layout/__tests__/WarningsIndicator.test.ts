// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import WarningsIndicator from "../WarningsIndicator.svelte";
import {
  warningsLogState,
  recordWarningEvent,
  clearWarningsLog,
} from "$lib/stores/warnings-log.svelte";
import {
  warningDialogState,
  dismissWarningDialog,
} from "$lib/stores/warning-dialog.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";

vi.mock("@tauri-apps/plugin-store", () => ({
  Store: { load: vi.fn() },
}));

beforeEach(() => {
  clearWarningsLog();
  dismissWarningDialog();
});

describe("WarningsIndicator", () => {
  it("hides while the log is empty", () => {
    render(WarningsIndicator);
    expect(
      screen.queryByRole("button", { name: "Latest warnings" }),
    ).toBeNull();
  });

  it("lists entries and opens the warning dialog with context", async () => {
    recordWarningEvent({
      action: "Print",
      fileName: "doc.md",
      kind: "warning",
      warnings: ["w1", "w2"],
    });
    render(WarningsIndicator);
    const button = screen.getByRole("button", { name: "Latest warnings" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await fireEvent.click(button);
    const dialog = await screen.findByRole("dialog", {
      name: "Latest warnings",
    });
    expect(dialog.textContent).toContain("Print");
    expect(dialog.textContent).toContain("w1");

    // Row click opens the shared warning dialog with the entry's context.
    await fireEvent.click(dialog.querySelector(".entry-row") as HTMLElement);
    expect(warningDialogState.current?.warnings).toEqual(["w1", "w2"]);
    expect(warningDialogState.current?.context).toEqual({
      at: expect.any(Number),
      fileName: "doc.md",
      action: "Print",
    });
    dismissWarningDialog();
  });

  it("clear empties the log and hides the button", async () => {
    recordWarningEvent({
      action: "Print",
      fileName: null,
      kind: "error",
      warnings: ["e"],
    });
    render(WarningsIndicator);
    await fireEvent.click(
      screen.getByRole("button", { name: "Latest warnings" }),
    );
    await fireEvent.click(await screen.findByRole("button", { name: "Clear" }));
    expect(warningsLogState.entries).toHaveLength(0);
    expect(
      screen.queryByRole("button", { name: "Latest warnings" }),
    ).toBeNull();
  });

  it("has no accessibility violations", async () => {
    recordWarningEvent({
      action: "Export PDF",
      fileName: "doc.md",
      kind: "warning",
      warnings: ["w"],
    });
    const { container } = render(WarningsIndicator);
    await checkA11y(container);
  });
});
