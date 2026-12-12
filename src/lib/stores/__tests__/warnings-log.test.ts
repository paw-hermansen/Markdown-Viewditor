import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The store is a mirror of the Rust-owned log: it never computes state
 * itself — it forwards mutations (`record_warning`, `remove_warning`,
 * `clear_warnings`) and applies the `{rev, entries}` snapshots that come
 * back or arrive on the `warnings-changed` broadcast. These tests pin that
 * contract; the state machine (ids, 24 h prune, 50-entry cap) is pinned on
 * the Rust side (`src-tauri/src/commands/warnings.rs`).
 */
const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  unlisten: vi.fn(),
  listenHandler: {
    current: null as null | ((event: { payload: unknown }) => void),
  },
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(
    (_event: string, handler: (e: { payload: unknown }) => void) => {
      mocks.listenHandler.current = handler;
      return Promise.resolve(mocks.unlisten);
    },
  ),
}));

import {
  warningsLogState,
  destroyWarningsLog,
  initWarningsLog,
  recordWarningEvent,
  removeWarningEntry,
  clearWarningsLog,
} from "../warnings-log.svelte";

/** Snapshots carry Rust's revision counter — every one here is fresh. */
let rev = 0;
function snapshot(entries: unknown[]) {
  return { rev: ++rev, entries };
}

function entry(action: string, id = 1) {
  return {
    id,
    at: 1_760_000_000_000,
    fileName: "doc.md",
    action,
    kind: "warning" as const,
    warnings: ["w"],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Store module state (the subscription) survives between tests — drop it.
  destroyWarningsLog();
  mocks.listenHandler.current = null;
  warningsLogState.entries = [];
  warningsLogState.panelOpen = false;
});

describe("warnings log store (mirror of the shared log)", () => {
  it("init seeds the mirror from Rust and subscribes to the broadcast", async () => {
    mocks.invoke.mockResolvedValue(snapshot([entry("Print")]));
    await initWarningsLog();
    expect(mocks.invoke).toHaveBeenCalledWith("list_warnings");
    expect(warningsLogState.entries.map((e) => e.action)).toEqual(["Print"]);
    expect(mocks.listenHandler.current).not.toBeNull();
  });

  it("applies broadcast snapshots — other windows' mutations arrive live", async () => {
    mocks.invoke.mockResolvedValue(snapshot([]));
    await initWarningsLog();
    mocks.invoke.mockResolvedValue(snapshot([entry("Export PDF", 2)]));
    mocks.listenHandler.current?.({
      payload: snapshot([entry("Export PDF", 2)]),
    });
    // A dismiss elsewhere arrives the same way.
    mocks.listenHandler.current?.({ payload: snapshot([]) });
    expect(warningsLogState.entries).toHaveLength(0);
  });

  it("drops a stale snapshot that lost an IPC race", async () => {
    mocks.invoke.mockResolvedValue(snapshot([entry("New", 2)]));
    await initWarningsLog();
    const freshRev = rev;
    // An older snapshot (lower rev) must not resurrect the previous state.
    mocks.listenHandler.current?.({
      payload: { rev: freshRev - 1, entries: [entry("Old", 1)] },
    });
    expect(warningsLogState.entries.map((e) => e.action)).toEqual(["New"]);
  });

  it("records events through Rust and mirrors the result", async () => {
    mocks.invoke.mockResolvedValue(snapshot([entry("Print")]));
    const event = {
      action: "Print",
      fileName: "doc.md",
      kind: "warning" as const,
      warnings: ["a", "b"],
      savedPath: null,
    };
    await recordWarningEvent(event);
    expect(mocks.invoke).toHaveBeenCalledWith("record_warning", { event });
    expect(warningsLogState.entries.map((e) => e.action)).toEqual(["Print"]);
  });

  it("ignores events without warnings", async () => {
    await recordWarningEvent({
      action: "Print",
      fileName: null,
      kind: "warning",
      warnings: [],
    });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(warningsLogState.entries).toHaveLength(0);
  });

  it("dismisses one entry by id, wherever it was recorded", async () => {
    mocks.invoke.mockResolvedValue(snapshot([entry("Keep", 2)]));
    await removeWarningEntry(1);
    expect(mocks.invoke).toHaveBeenCalledWith("remove_warning", { id: 1 });
    expect(warningsLogState.entries.map((e) => e.id)).toEqual([2]);
  });

  it("clear empties the shared log and closes the panel", async () => {
    warningsLogState.entries = [entry("Print")];
    warningsLogState.panelOpen = true;
    mocks.invoke.mockResolvedValue(snapshot([]));
    await clearWarningsLog();
    expect(mocks.invoke).toHaveBeenCalledWith("clear_warnings");
    expect(warningsLogState.entries).toHaveLength(0);
    expect(warningsLogState.panelOpen).toBe(false);
  });

  it("init is idempotent — one broadcast subscription per window", async () => {
    mocks.invoke.mockResolvedValue(snapshot([]));
    await initWarningsLog();
    await initWarningsLog();
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    const { listen } = await import("@tauri-apps/api/event");
    expect(listen).toHaveBeenCalledTimes(1);
  });

  it("destroy drops the broadcast subscription", async () => {
    mocks.invoke.mockResolvedValue(snapshot([]));
    await initWarningsLog();
    destroyWarningsLog();
    expect(mocks.unlisten).toHaveBeenCalled();
  });
});
