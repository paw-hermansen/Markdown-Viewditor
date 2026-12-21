// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";
import WarningDialog from "$lib/components/WarningDialog.svelte";
import {
  showWarningDialog,
  dismissWarningDialog,
} from "$lib/stores/warning-dialog.svelte";

/**
 * The dialog is the detail view of the "latest warnings" log, so its chrome
 * follows the entry's kind: "Error" wording and error color for failed
 * operations, "Warnings" for degraded output.
 */
describe("WarningDialog", () => {
  beforeEach(() => {
    dismissWarningDialog();
  });

  it("titles and describes a warning entry as warnings", () => {
    showWarningDialog(["w1", "w2"], "", {
      at: 1_760_000_000_000,
      fileName: "doc.md",
      action: "Print",
      kind: "warning",
    });
    render(WarningDialog);
    expect(screen.getByRole("alertdialog", { name: "Warnings" })).toBeTruthy();
    expect(screen.getByText("2 warnings occurred.")).toBeTruthy();
    dismissWarningDialog();
  });

  it("titles and describes an error entry as an error", () => {
    showWarningDialog(["Failed to read the file.", "not found"], "", {
      at: 1_760_000_000_000,
      fileName: "doc.md",
      action: "Read",
      kind: "error",
    });
    render(WarningDialog);
    expect(screen.getByRole("alertdialog", { name: "Error" })).toBeTruthy();
    expect(screen.getByText("2 errors occurred.")).toBeTruthy();
    expect(screen.getByText(/Read · doc\.md/)).toBeTruthy();
    dismissWarningDialog();
  });

  it("uses the singular for a single line", () => {
    showWarningDialog(["boom"], "", {
      at: 1_760_000_000_000,
      fileName: "doc.md",
      action: "Save",
      kind: "error",
    });
    render(WarningDialog);
    expect(screen.getByText("1 error occurred.")).toBeTruthy();
    dismissWarningDialog();
  });

  it("has no accessibility violations", async () => {
    showWarningDialog(["w"], "", {
      at: 1_760_000_000_000,
      fileName: "doc.md",
      action: "Read",
      kind: "error",
    });
    const { container } = render(WarningDialog);
    await checkA11y(container);
    dismissWarningDialog();
  });
});
