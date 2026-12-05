import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockStore = {
  get: vi.fn(),
  set: vi.fn(),
  save: vi.fn(),
};

vi.mock("@tauri-apps/plugin-store", () => ({
  Store: {
    load: vi.fn(() => Promise.resolve(mockStore)),
  },
}));

import {
  warningsLogState,
  loadWarningsLog,
  recordWarningEvent,
  clearWarningsLog,
} from "../warnings-log.svelte";

const HOUR = 60 * 60 * 1000;

function entry(action: string, warnings = ["w"]) {
  return { action, fileName: "doc.md", kind: "warning" as const, warnings };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  warningsLogState.entries = [];
  warningsLogState.panelOpen = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("warnings log store", () => {
  it("records events newest-first with their context", () => {
    recordWarningEvent(entry("Print", ["a", "b"]));
    recordWarningEvent(entry("Export ODT", ["c"]));
    expect(warningsLogState.entries).toHaveLength(2);
    expect(warningsLogState.entries[0].action).toBe("Export ODT");
    expect(warningsLogState.entries[1].warnings).toEqual(["a", "b"]);
    expect(warningsLogState.entries[1].kind).toBe("warning");
    expect(warningsLogState.entries[1].fileName).toBe("doc.md");
    expect(warningsLogState.entries[1].id).toBeLessThan(
      warningsLogState.entries[0].id,
    );
  });

  it("ignores events without warnings", () => {
    recordWarningEvent(entry("Print", []));
    expect(warningsLogState.entries).toHaveLength(0);
  });

  it("prunes entries older than 24 hours", () => {
    vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
    recordWarningEvent(entry("Old"));
    vi.setSystemTime(new Date("2026-12-06T11:59:00Z"));
    recordWarningEvent(entry("Fresh"));
    expect(warningsLogState.entries.map((e) => e.action)).toEqual([
      "Fresh",
      "Old",
    ]);
    // Two minutes later the old entry ages out.
    vi.setSystemTime(new Date("2026-12-06T12:01:00Z"));
    recordWarningEvent(entry("Newest"));
    expect(warningsLogState.entries.map((e) => e.action)).toEqual([
      "Newest",
      "Fresh",
    ]);
  });

  it("caps the log at 50 entries", () => {
    for (let i = 0; i < 60; i++) {
      recordWarningEvent(entry(`E${i}`));
    }
    expect(warningsLogState.entries).toHaveLength(50);
    // The newest 50 survive.
    expect(warningsLogState.entries[0].action).toBe("E59");
    expect(warningsLogState.entries[49].action).toBe("E10");
  });

  it("persists the log debounced", async () => {
    // Persistence goes through the store handle that loadWarningsLog()
    // opens at startup.
    await loadWarningsLog();
    recordWarningEvent(entry("Print"));
    expect(mockStore.set).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    await vi.runAllTimersAsync();
    expect(mockStore.set).toHaveBeenCalledWith("entries", [
      expect.objectContaining({ action: "Print" }),
    ]);
    expect(mockStore.save).toHaveBeenCalled();
  });

  it("loads persisted entries and prunes stale ones", async () => {
    vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
    mockStore.get.mockResolvedValue([
      {
        id: 7,
        at: Date.now() - 2 * HOUR,
        fileName: "doc.md",
        action: "Print",
        kind: "warning",
        warnings: ["w"],
      },
      {
        id: 8,
        at: Date.now() - 25 * HOUR, // stale
        fileName: null,
        action: "Export PDF",
        kind: "error",
        warnings: ["e"],
      },
    ]);
    await loadWarningsLog();
    expect(warningsLogState.entries.map((e) => e.id)).toEqual([7]);
    // Loaded ids do not collide with future ones.
    recordWarningEvent(entry("New"));
    expect(warningsLogState.entries[0].id).toBeGreaterThan(7);
  });

  it("clear empties the log and closes the panel", () => {
    recordWarningEvent(entry("Print"));
    warningsLogState.panelOpen = true;
    clearWarningsLog();
    expect(warningsLogState.entries).toHaveLength(0);
    expect(warningsLogState.panelOpen).toBe(false);
    vi.advanceTimersByTime(500);
    vi.runAllTimersAsync();
  });
});
