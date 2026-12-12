import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("$lib/stores/editor.svelte", () => ({
  editorState: { content: "" },
  getSavedContent: vi.fn(() => ""),
  hasUnsavedChanges: vi.fn(() => false),
  markSaved: vi.fn(),
  updateWordCount: vi.fn(),
}));

vi.mock("$lib/stores/settings.svelte", () => ({
  settingsState: { splitRatio: 50, recentFiles: [], lastOpenedFile: null },
  updateLastOpenedFile: vi.fn(),
}));

vi.mock("$lib/stores/file.svelte", () => ({
  fileState: {
    currentFile: null as string | null,
    currentFileMtime: null,
    currentFileSize: null,
    changeStatus: "unchanged",
    externallyModified: false,
    isReadOnly: null,
    forceSaveAs: false,
  },
}));

import {
  tabsState,
  createTab,
  findTabByPath,
  tabById,
  parkActive,
  moveTab,
  moveTabBy,
  snapshotTab,
  insertTransferTab,
  type TabTransfer,
} from "../tabs.svelte";
import { fileState } from "$lib/stores/file.svelte";
import { editorState } from "$lib/stores/editor.svelte";

// `tabsState` is a deep `$state` proxy: reads return reactive copies of the
// raw objects handed to createTab, so identity assertions go through `id`.
function expectFound(path: string, tabId: number) {
  expect(findTabByPath(path)?.id).toBe(tabId);
}

describe("tabs store", () => {
  beforeEach(() => {
    tabsState.tabs = [];
    tabsState.activeId = -1;
    fileState.currentFile = null;
  });

  describe("findTabByPath", () => {
    it("finds a parked tab by its exact path", () => {
      const tab = createTab("split", 50, "/home/paw/x.md");
      tabsState.tabs = [tab];

      expectFound("/home/paw/x.md", tab.id);
    });

    it("matches across slash styles (Windows)", () => {
      // A link-clicked path arrives with forward slashes (`C:/Users/...`,
      // see resolveLink) while the tab may hold the dialog's backslash
      // spelling — same file, different string. Regression: opening the same
      // file twice because `===` failed.
      const tab = createTab("split", 50, "C:\\Users\\paw\\x.md");
      tabsState.tabs = [tab];

      expectFound("C:/Users/paw/x.md", tab.id);
    });

    it("matches case-insensitively for Windows-shaped paths", () => {
      const tab = createTab("split", 50, "C:\\Users\\Paw\\x.md");
      tabsState.tabs = [tab];

      expectFound("c:/users/paw/X.md", tab.id);
    });

    it("keeps Unix paths case-sensitive", () => {
      const tab = createTab("split", 50, "/home/paw/x.md");
      tabsState.tabs = [tab];

      expect(findTabByPath("/home/Paw/x.md")).toBeUndefined();
    });

    it("ignores verbatim (\\\\?\\) prefixes on either side", () => {
      const tab = createTab("split", 50, "\\\\?\\C:\\Users\\paw\\x.md");
      tabsState.tabs = [tab];

      expectFound("C:/Users/paw/x.md", tab.id);
    });

    it("returns undefined when no tab matches", () => {
      tabsState.tabs = [createTab("split", 50, "/home/paw/x.md")];

      expect(findTabByPath("/home/paw/other.md")).toBeUndefined();
      expect(findTabByPath("/home/paw/x.md")).toBeDefined();
    });

    it("skips tabs without a path", () => {
      tabsState.tabs = [createTab("split", 50, null)];

      expect(findTabByPath("/home/paw/x.md")).toBeUndefined();
    });

    it("reads the active tab's path from the file store", () => {
      // The active tab lives in the global stores; its DocTab.file snapshot
      // is stale by design (see module doc in tabs.svelte.ts).
      const tab = createTab("split", 50, "C:\\Users\\paw\\stale.md");
      tabsState.tabs = [tab];
      tabsState.activeId = tab.id;
      fileState.currentFile = "C:/Users/paw/current.md";

      expectFound("C:/Users/paw/current.md", tab.id);
      expect(findTabByPath("C:/Users/paw/stale.md")).toBeUndefined();
    });
  });

  describe("parkActive", () => {
    it("records the parked scroll anchor and view mode", () => {
      const tab = createTab("split", 50);
      tabsState.tabs = [tab];
      tabsState.activeId = tab.id;
      const anchor = { line: 12, fraction: 0.25 };

      parkActive("viewer", undefined, anchor);

      const parked = tabById(tab.id);
      expect(parked.anchor).toEqual(anchor);
      expect(parked.viewMode).toBe("viewer");
    });

    it("stores a null anchor when capture failed", () => {
      const tab = createTab("split", 50);
      tabsState.tabs = [tab];
      tabsState.activeId = tab.id;

      parkActive("split");

      expect(tabById(tab.id).anchor).toBeNull();
    });
  });

  describe("moveTab / moveTabBy", () => {
    function threeTabs(): [number, number, number] {
      const a = createTab("split", 50, "/a/a.md");
      const b = createTab("split", 50, "/b/b.md");
      const c = createTab("split", 50, "/c/c.md");
      tabsState.tabs = [a, b, c];
      return [a.id, b.id, c.id];
    }

    it("moves a tab to a later index", () => {
      const [a, b, c] = threeTabs();

      expect(moveTab(a, 2)).toBe(2);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([b, c, a]);
    });

    it("moves a tab to an earlier index", () => {
      const [a, b, c] = threeTabs();

      expect(moveTab(c, 0)).toBe(0);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([c, a, b]);
    });

    it("clamps the target index to the array bounds", () => {
      const [a, b, c] = threeTabs();

      expect(moveTab(a, 99)).toBe(2);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([b, c, a]);

      expect(moveTab(a, -5)).toBe(0);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([a, b, c]);
    });

    it("is a no-op for a same-index move", () => {
      const [a, b, c] = threeTabs();

      expect(moveTab(b, 1)).toBe(1);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([a, b, c]);
    });

    it("ignores an unknown id", () => {
      const [a, b, c] = threeTabs();

      expect(moveTab(42, 0)).toBe(-1);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([a, b, c]);
    });

    it("keeps the active tab active (id-based, no park/load)", () => {
      const [a, b, c] = threeTabs();
      tabsState.activeId = b;

      moveTab(b, 2);

      expect(tabsState.activeId).toBe(b);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([a, c, b]);
    });

    it("moveTabBy steps one position and clamps without wrapping", () => {
      const [a, b, c] = threeTabs();

      moveTabBy(c, -1);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([a, c, b]);

      moveTabBy(c, -1);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([c, a, b]);

      // Clamped at the left edge: no wrap to the right end.
      moveTabBy(c, -1);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([c, a, b]);

      // Clamped at the right edge: no wrap to the left end.
      moveTabBy(b, 1);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([c, a, b]);

      moveTabBy(a, 1);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([c, b, a]);
    });

    it("moveTabBy ignores an unknown id", () => {
      const [a, b, c] = threeTabs();

      moveTabBy(42, 1);
      expect(tabsState.tabs.map((t) => t.id)).toEqual([a, b, c]);
    });
  });

  describe("tab transfer snapshots", () => {
    // Regression: a restored-but-not-yet-read (pending) tab used to
    // transfer its empty placeholder as if it were the document — the
    // target window showed an empty editor for a full file, one Save away
    // from truncating it on disk.
    it("marks a pending tab as pending — its content is NOT the document", () => {
      const tab = createTab("split", 50, "/docs/Layout.md", true);
      tabsState.tabs = [tab];

      const snap = snapshotTab(tab, "split");

      expect(snap.pending).toBe(true);
      expect(snap.path).toBe("/docs/Layout.md");
    });

    it("carries the parked content of a loaded inactive tab", () => {
      const tab = createTab("split", 50, "/a.md");
      tab.content = "draft text";
      tab.saved = "saved text";
      tabsState.tabs = [tab];

      const snap = snapshotTab(tab, "split");

      expect(snap.pending).toBe(false);
      expect(snap.content).toBe("draft text");
      expect(snap.saved).toBe("saved text");
    });

    it("snapshots the active tab from the live stores (unsaved buffer included)", () => {
      const tab = createTab("split", 50, "/a.md");
      tabsState.tabs = [tab];
      tabsState.activeId = tab.id;
      editorState.content = "live content";
      fileState.currentFile = "/a.md";

      const snap = snapshotTab(tab, "editor");

      expect(snap.pending).toBe(false);
      expect(snap.content).toBe("live content");
      expect(snap.viewMode).toBe("editor");
      expect(snap.path).toBe("/a.md");
    });

    const transfer = (over: Partial<TabTransfer> = {}): TabTransfer => ({
      path: "/docs/Layout.md",
      content: "",
      saved: "",
      viewMode: "split",
      splitRatio: 50,
      file: {
        currentFile: "/docs/Layout.md",
        currentFileMtime: 1,
        currentFileSize: 2,
        changeStatus: "unchanged",
        externallyModified: false,
        isReadOnly: false,
        forceSaveAs: false,
      },
      pending: false,
      ...over,
    });

    it("insertTransferTab keeps the pending flag so the target reads the file", () => {
      const inserted = insertTransferTab(transfer({ pending: true }));

      expect(inserted.pending).toBe(true);
      expect(inserted.file.currentFile).toBe("/docs/Layout.md");
    });

    it("insertTransferTab carries content for a fully loaded tab", () => {
      const inserted = insertTransferTab(
        transfer({ content: "draft text", viewMode: "viewer" }),
      );

      expect(inserted.pending).toBe(false);
      expect(inserted.content).toBe("draft text");
      expect(inserted.viewMode).toBe("viewer");
    });
  });
});
