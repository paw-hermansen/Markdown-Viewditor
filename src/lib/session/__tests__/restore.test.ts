import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockStore = {
  get: vi.fn(),
  set: vi.fn(),
  save: vi.fn(),
};

const { mockWindow } = vi.hoisted(() => ({ mockWindow: { label: "main" } }));

vi.mock("@tauri-apps/plugin-store", () => ({
  Store: {
    load: vi.fn(() => Promise.resolve(mockStore)),
  },
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => mockWindow,
}));

vi.mock("@tauri-apps/api/core", () => ({
  // Identity canonicalization: the restore path only needs the paths back in
  // the order it handed them over.
  invoke: vi.fn((cmd: string, args?: { paths?: string[] }) => {
    if (cmd === "opened_urls")
      return Promise.resolve({ opened: [], missing: [] });
    if (cmd === "canonicalize_paths") return Promise.resolve(args?.paths ?? []);
    return Promise.resolve(null);
  }),
}));

vi.mock("$lib/stores/editor.svelte", () => ({
  DEFAULT_CONTENT: "# Welcome",
  editorState: { content: "" },
  updateContent: vi.fn(),
  updateCursorPosition: vi.fn(),
  markSaved: vi.fn(),
  getSavedContent: vi.fn(() => ""),
  hasUnsavedChanges: vi.fn(() => false),
  updateWordCount: vi.fn(),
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
    isLoadingContent: false,
  },
  closeFile: vi.fn(),
}));

vi.mock("$lib/stores/toast.svelte", () => ({
  toast: { error: vi.fn(), info: vi.fn(), warning: vi.fn(), success: vi.fn() },
  dismiss: vi.fn(),
}));

vi.mock("$lib/stores/warnings-log.svelte", () => ({
  recordWarningEvent: vi.fn().mockResolvedValue(undefined),
  initWarningsLog: vi.fn().mockResolvedValue(undefined),
  destroyWarningsLog: vi.fn(),
}));

import { restoreSession } from "$lib/session/restore";
import {
  getSessionSnapshot,
  loadSettings,
  settingsState,
  updateSetting,
} from "$lib/stores/settings.svelte";
import {
  createTab,
  tabById,
  tabPath,
  tabsState,
  type DocTab,
} from "$lib/stores/tabs.svelte";
import { fileState } from "$lib/stores/file.svelte";

/** The startup shape +page.svelte builds before `restoreSession` runs: one
 *  placeholder tab standing for the live, still-empty document. */
function mountPlaceholder() {
  tabsState.tabs = [
    createTab(settingsState.viewMode, settingsState.splitRatio),
  ];
  tabsState.activeId = tabsState.tabs[0].id;
  fileState.currentFile = null;
}

/**
 * Stand-in for commands/file-ops.ts. It mirrors the one thing the restore
 * path depends on — switching tabs moves the path into the live stores, so
 * `tabPath()` answers for the active tab exactly as it does in the app.
 */
const fileOps = {
  activateTab: vi.fn(async (tab: DocTab) => {
    tabsState.activeId = tab.id;
    fileState.currentFile = tab.file.currentFile;
  }),
  applyDiskContent: vi.fn(async () => {}),
  loadContentIntoEditor: vi.fn(async () => true),
  openFile: vi.fn(async () => {}),
};

const THREE_TABS = [
  { path: "/a/one.md", viewMode: "split", splitRatio: 0.5 },
  { path: "/b/two.md", viewMode: "editor", splitRatio: 0.4 },
  { path: "/c/three.md", viewMode: "viewer", splitRatio: 0.6 },
];

describe("startup session restore", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockWindow.label = "main";
    tabsState.tabs = [];
    tabsState.activeId = -1;
    fileState.currentFile = null;
    mockStore.get.mockResolvedValue({
      windowSessions: {
        main: {
          openTabs: THREE_TABS,
          activeTab: 1,
          theme: "github-dark",
          zoom: 1,
        },
      },
    });
    await loadSettings();
    mountPlaceholder();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("restores every saved document even after the persist effect rewrites the live mirror", async () => {
    // The precondition for the bug: the tab-persist effect in +page.svelte
    // runs before this and overwrites the live mirror with the placeholder's
    // (empty) tab list. The restore must not read that field.
    updateSetting("openTabs", []);
    updateSetting("activeTab", 0);
    expect(settingsState.openTabs).toEqual([]);

    await restoreSession({ label: "main", fileOps, restoreWindow: vi.fn() });

    expect(tabsState.tabs.map(tabPath)).toEqual([
      "/a/one.md",
      "/b/two.md",
      "/c/three.md",
    ]);
    // The saved active tab is the one shown, with its path live.
    expect(tabPath(tabById(tabsState.activeId))).toBe("/b/two.md");
    // ...and the placeholder tab is gone.
    expect(tabsState.tabs).toHaveLength(3);
  });

  it("does not fall back to the last opened file when a session was restored", async () => {
    settingsState.lastOpenedFile = "/a/one.md";
    updateSetting("openTabs", []);

    await restoreSession({ label: "main", fileOps, restoreWindow: vi.fn() });

    // The single-document fallback is only for a launch with nothing saved.
    expect(fileOps.loadContentIntoEditor).not.toHaveBeenCalled();
    expect(fileOps.applyDiskContent).not.toHaveBeenCalled();
    expect(tabsState.tabs.map(tabPath)).toEqual([
      "/a/one.md",
      "/b/two.md",
      "/c/three.md",
    ]);
  });

  it("falls back to the last opened file when nothing was saved", async () => {
    mockStore.get.mockResolvedValue(null);
    await loadSettings();
    mountPlaceholder();
    settingsState.lastOpenedFile = "/only.md";

    await restoreSession({ label: "main", fileOps, restoreWindow: vi.fn() });

    expect(fileOps.loadContentIntoEditor).toHaveBeenCalledWith("/only.md");
  });

  it("restores only this window's own tabs", async () => {
    mockWindow.label = "doc-1";
    mockStore.get.mockResolvedValue({
      windowSessions: {
        main: {
          openTabs: [{ path: "/main.md", viewMode: "split", splitRatio: 0.5 }],
          activeTab: 0,
          theme: "github-dark",
          zoom: 1,
        },
        "doc-1": {
          openTabs: [{ path: "/mine.md", viewMode: "split", splitRatio: 0.5 }],
          activeTab: 0,
          theme: "nord",
          zoom: 1,
        },
      },
    });
    await loadSettings();
    mountPlaceholder();

    await restoreSession({ label: "doc-1", fileOps, restoreWindow: vi.fn() });

    expect(tabsState.tabs.map(tabPath)).toEqual(["/mine.md"]);
    expect(getSessionSnapshot().openTabs.map((t) => t.path)).toEqual([
      "/mine.md",
    ]);
  });
});
