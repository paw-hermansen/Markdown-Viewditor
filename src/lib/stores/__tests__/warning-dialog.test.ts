import { describe, expect, it } from "vitest";
import {
  dismissWarningDialog,
  showWarningDialog,
  warningDialogState,
} from "../warning-dialog.svelte";

describe("warning dialog store", () => {
  it("resolves when dismissed", async () => {
    let resolved = false;
    const shown = showWarningDialog(["w1", "w2"], "/tmp/x").then(() => {
      resolved = true;
    });
    expect(warningDialogState.current?.warnings).toEqual(["w1", "w2"]);
    expect(resolved).toBe(false);
    dismissWarningDialog();
    await shown;
    expect(resolved).toBe(true);
    expect(warningDialogState.current).toBeNull();
  });

  it("resolves superseded waiters when a new dialog is shown", async () => {
    const first = showWarningDialog(["old"], "");
    let secondResolved = false;
    const second = showWarningDialog(["new"], "").then(() => {
      secondResolved = true;
    });
    await first; // never leaks — superseded show resolves it
    expect(secondResolved).toBe(false);
    dismissWarningDialog();
    await second;
  });

  it("carries the log-entry context through", async () => {
    const context = { at: 1_000_000_000, fileName: "doc.md", action: "Print" };
    const shown = showWarningDialog(["w"], "", context);
    expect(warningDialogState.current?.context).toEqual(context);
    dismissWarningDialog();
    await shown;
  });
});
