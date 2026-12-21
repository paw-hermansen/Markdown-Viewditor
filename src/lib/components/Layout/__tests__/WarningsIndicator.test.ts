// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import WarningsIndicator from "../WarningsIndicator.svelte";
import {
  warningsLogState,
  initWarningsLog,
  destroyWarningsLog,
  type WarningLogEntry,
} from "$lib/stores/warnings-log.svelte";
import {
  warningDialogState,
  dismissWarningDialog,
} from "$lib/stores/warning-dialog.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";

/**
 * The indicator reads the shared-log mirror (`warningsLogState`) and
 * mutates it through the Rust commands — mocked here as a tiny fake
 * backend returning `{rev, entries}` snapshots.
 */
const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  listenHandler: {
    current: null as null | ((event: { payload: unknown }) => void),
  },
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(
    (_event: string, handler: (e: { payload: unknown }) => void) => {
      mocks.listenHandler.current = handler;
      return Promise.resolve(vi.fn());
    },
  ),
}));

let rev = 0;

function seed(...entries: WarningLogEntry[]) {
  warningsLogState.entries = entries;
}

function entry(overrides: Partial<WarningLogEntry> = {}): WarningLogEntry {
  return {
    id: 1,
    at: 1_760_000_000_000,
    fileName: "doc.md",
    action: "Print",
    kind: "warning",
    warnings: ["w"],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Store module state (the subscription) survives between tests — drop it.
  destroyWarningsLog();
  mocks.listenHandler.current = null;
  seed();
  warningsLogState.panelOpen = false;
  dismissWarningDialog();
  // Fake backend: dismiss/clear return the resulting snapshot.
  mocks.invoke.mockImplementation(
    async (cmd: string, args?: { id: number }) => {
      if (cmd === "remove_warning") {
        return {
          rev: ++rev,
          entries: warningsLogState.entries.filter((e) => e.id !== args?.id),
        };
      }
      return { rev: ++rev, entries: [] };
    },
  );
});

describe("WarningsIndicator", () => {
  it("hides while the log is empty", () => {
    render(WarningsIndicator);
    expect(
      screen.queryByRole("button", { name: "Latest warnings" }),
    ).toBeNull();
  });

  it("lists entries and opens the warning dialog with context", async () => {
    seed(entry({ warnings: ["w1", "w2"] }));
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
    expect(warningDialogState.current?.kind).toBe("warning");
    expect(warningDialogState.current?.context).toEqual({
      at: expect.any(Number),
      fileName: "doc.md",
      action: "Print",
      kind: "warning",
    });
    dismissWarningDialog();
  });

  it("dismisses a single entry through the shared log", async () => {
    seed(entry({ id: 1 }), entry({ id: 2, action: "Export PDF" }));
    render(WarningsIndicator);
    await fireEvent.click(
      screen.getByRole("button", { name: "Latest warnings" }),
    );
    const dismiss = await screen.findByRole("button", {
      name: "Dismiss Print · doc.md",
    });
    await fireEvent.click(dismiss);
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("remove_warning", { id: 1 }),
    );
    await waitFor(() =>
      expect(warningsLogState.entries.map((e) => e.id)).toEqual([2]),
    );
  });

  it("clear empties the shared log and hides the button", async () => {
    seed(entry());
    render(WarningsIndicator);
    await fireEvent.click(
      screen.getByRole("button", { name: "Latest warnings" }),
    );
    await fireEvent.click(await screen.findByRole("button", { name: "Clear" }));
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("clear_warnings"),
    );
    await waitFor(() => expect(warningsLogState.entries).toHaveLength(0));
    expect(
      screen.queryByRole("button", { name: "Latest warnings" }),
    ).toBeNull();
  });

  it("has no accessibility violations", async () => {
    seed(entry({ action: "Export PDF" }));
    const { container } = render(WarningsIndicator);
    await checkA11y(container);
  });

  it("stays in step when the shared log changes elsewhere", async () => {
    // Subscribing to the broadcast like the app does at startup, then
    // seeding the mirror (the fake backend has no entries).
    await initWarningsLog();
    seed(entry());
    render(WarningsIndicator);
    expect(
      screen.getByRole("button", { name: "Latest warnings" }),
    ).not.toBeNull();
    // Another window's clear/dismiss arrives as a broadcast snapshot.
    mocks.listenHandler.current?.({
      payload: { rev: rev + 1000, entries: [] },
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Latest warnings" }),
      ).toBeNull(),
    );
  });
});
