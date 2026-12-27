// @vitest-environment jsdom
import { render, screen, waitFor, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import Page from "../+page.svelte";
import { hasUnsavedChanges, getSavedContent } from "$lib/stores/editor.svelte";
import { settingsState } from "$lib/stores/settings.svelte";
import { tabPath, tabById, tabsState } from "$lib/stores/tabs.svelte";
import { emitTo } from "@tauri-apps/api/event";
import { MSG } from "$lib/constants/messages";
import { clearCommands, getCommand } from "$lib/commands/registry.svelte";
import { Window } from "@tauri-apps/api/window";
import { editorStub, resetEditorStub } from "./EditorStub.svelte";
import { viewerStub, resetViewerStub } from "./ViewerStub.svelte";

const {
  mockInvoke,
  defaultInvoke,
  mockOpenFile,
  mockSaveFile,
  mockSaveFileAs,
  mockShowSaveDialog,
  mockReadFile,
  mockCloseFile,
  mockGetFileName,
  mockGetFileInfo,
  mockCheckExternalModification,
  mockMarkCurrentFileDeleted,
  mockConfirmSaveDiscardCancel,
  mockConfirmOverwrite,
  mockConfirmReload,
  mockConfirmOk,
  mockFileState,
  mockSetZoom,
  mockToastError,
  mockFlushSettings,
  mockDropWindowSession,
} = vi.hoisted(() => {
  const mockFileState = {
    currentFile: null as string | null,
    isLoading: false,
    isLoadingContent: false,
    error: null as string | null,
    currentFileMtime: null as number | null,
    currentFileSize: null as number | null,
    changeStatus: "unchanged" as "unchanged" | "modified" | "deleted",
    externallyModified: false,
    isReadOnly: null as boolean | null,
    forceSaveAs: false,
  };
  // Mirrors the real `opened_urls` report and `canonicalize_paths` behavior
  // (identity) so startup flows the same way it does in the app.
  const defaultInvoke = (cmd: string, args?: { paths?: string[] }) => {
    if (cmd === "opened_urls")
      return Promise.resolve({ opened: [], missing: [] });
    if (cmd === "canonicalize_paths") return Promise.resolve(args?.paths ?? []);
    return Promise.resolve(null);
  };
  return {
    mockInvoke: vi.fn().mockImplementation(defaultInvoke),
    defaultInvoke,
    mockOpenFile: vi.fn().mockResolvedValue(null),
    mockSaveFile: vi.fn().mockResolvedValue(true),
    mockSaveFileAs: vi.fn().mockResolvedValue(null),
    mockShowSaveDialog: vi.fn().mockResolvedValue(null),
    // Like the real readFile: connects the path to the (mocked) file state.
    mockReadFile: vi.fn(),
    mockCloseFile: vi.fn(() => {
      mockFileState.currentFile = null;
      mockFileState.currentFileMtime = null;
      mockFileState.currentFileSize = null;
      mockFileState.changeStatus = "unchanged";
      mockFileState.externallyModified = false;
      mockFileState.isReadOnly = null;
      mockFileState.forceSaveAs = false;
      mockFileState.error = null;
    }),
    mockGetFileName: vi.fn((path: string) => path.split("/").pop() ?? path),
    mockGetFileInfo: vi.fn().mockResolvedValue(null),
    mockCheckExternalModification: vi.fn().mockResolvedValue("unchanged"),
    mockMarkCurrentFileDeleted: vi.fn(),
    mockConfirmSaveDiscardCancel: vi.fn().mockResolvedValue("discard"),
    mockConfirmOverwrite: vi.fn().mockResolvedValue(true),
    mockConfirmReload: vi.fn().mockResolvedValue(true),
    mockConfirmOk: vi.fn().mockResolvedValue(true),
    mockFileState,
    mockSetZoom: vi.fn().mockResolvedValue(undefined),
    mockToastError: vi.fn(),
    mockFlushSettings: vi.fn().mockResolvedValue(undefined),
    mockDropWindowSession: vi.fn().mockResolvedValue(undefined),
  };
});

/** Invoke mock whose `opened_urls` report carries `opened`/`missing`. */
function stubOpenedUrls(opened: string[], missing: string[] = []) {
  mockInvoke.mockImplementation((cmd: string, args?: { paths?: string[] }) => {
    if (cmd === "opened_urls") return Promise.resolve({ opened, missing });
    if (cmd === "canonicalize_paths") return Promise.resolve(args?.paths ?? []);
    return Promise.resolve(null);
  });
}

vi.mock("@tauri-apps/api/core", () => ({ invoke: mockInvoke }));

// Captures the page's event handlers by event name so tests can fire real
// events at the component (the listen mock resolves to an unlisten stub).
const { mockListen, capturedHandlers } = vi.hoisted(() => {
  const capturedHandlers: Record<
    string,
    (event: { payload: unknown }) => unknown
  > = {};
  const mockListen = vi.fn(
    (
      name: string,
      handler: (event: { payload: unknown }) => unknown,
      options?: unknown,
    ) => {
      capturedHandlers[name] = handler;
      // `options` is read by tests through mock.calls (listener scoping).
      void options;
      return Promise.resolve(vi.fn());
    },
  );
  return { mockListen, capturedHandlers };
});

vi.mock("@tauri-apps/api/event", () => ({
  listen: mockListen,
  once: vi.fn().mockResolvedValue(vi.fn()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitTo: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
  save: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
  openPath: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    label: "main",
    onCloseRequested: vi.fn(() => () => {}),
    onFocusChanged: vi.fn(() => () => {}),
    setFocus: vi.fn(() => Promise.resolve()),
  }),
  Window: { getAll: vi.fn(() => Promise.resolve([])) },
}));
vi.mock("@tauri-apps/api/webviewWindow", () => {
  // Constructable mock: `new WebviewWindow(...)` records the call (for
  // assertions) and hands back an instance with just what the page touches.
  class MockWebviewWindow {
    once() {
      return () => {};
    }
    maximize() {
      return Promise.resolve();
    }
    static getByLabel() {
      return Promise.resolve(null);
    }
  }
  return {
    WebviewWindow: Object.assign(
      vi.fn(function () {
        return new MockWebviewWindow();
      }),
      { getByLabel: () => Promise.resolve(null) },
    ),
  };
});
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ setZoom: mockSetZoom }),
}));

vi.mock("$lib/stores/file.svelte", () => ({
  fileState: mockFileState,
  openFile: mockOpenFile,
  showOpenDialog: vi.fn().mockResolvedValue(null),
  saveFile: mockSaveFile,
  saveFileAs: mockSaveFileAs,
  showSaveDialog: mockShowSaveDialog,
  readFile: mockReadFile,
  closeFile: mockCloseFile,
  getFileName: mockGetFileName,
  getFileInfo: mockGetFileInfo,
  checkExternalModification: mockCheckExternalModification,
  markCurrentFileDeleted: mockMarkCurrentFileDeleted,
}));

vi.mock("$lib/stores/confirm.svelte", () => ({
  confirmState: { current: null },
  confirmSaveDiscardCancel: mockConfirmSaveDiscardCancel,
  confirmOverwrite: mockConfirmOverwrite,
  confirmReload: mockConfirmReload,
  confirmOk: mockConfirmOk,
  resolveConfirm: vi.fn(),
}));

vi.mock("$lib/stores/toast.svelte", () => ({
  toastState: { items: [] },
  toast: { error: mockToastError, info: vi.fn(), warning: vi.fn() },
  dismiss: vi.fn(),
}));

vi.mock("$lib/stores/editor.svelte", () => ({
  DEFAULT_CONTENT: "# Hello World\n\nStart writing markdown here...",
  editorState: {
    content: "",
    cursorLine: 1,
    cursorCol: 1,
    wordCount: 0,
  },
  updateContent: vi.fn(),
  updateCursorPosition: vi.fn(),
  markSaved: vi.fn(),
  getSavedContent: vi.fn(() => ""),
  hasUnsavedChanges: vi.fn(() => false),
  updateWordCount: vi.fn(),
}));

vi.mock("$lib/stores/settings.svelte", () => {
  const settingsState = {
    viewMode: "split",
    editorFontSize: 14,
    editorFontFamily: "monospace",
    editorLineNumbers: true,
    editorWordWrap: false,
    viewerTheme: "github-dark",
    splitRatio: 0.5,
    lastOpenedFile: null as string | null,
    openTabs: [] as { path: string; viewMode: string; splitRatio: number }[],
    activeTab: 0,
    zoomLevel: 1,
    windowSessions: {} as Record<string, unknown>,
  };
  return {
    settingsState,
    // These tests seed `settingsState.openTabs` directly and never run
    // `loadSettings`, so there is no load-time snapshot to read: deriving it
    // from the mirror keeps `restoreSession` seeing what the test set up. The
    // ordering this shields the tests from — the tab-persist effect rewriting
    // that mirror before the restore reads it — is pinned for real in
    // lib/session/__tests__/restore.test.ts.
    getSessionSnapshot: () => ({
      openTabs: settingsState.openTabs,
      activeTab: settingsState.activeTab,
    }),
    loadSettings: vi.fn().mockResolvedValue(undefined),
    updateViewMode: vi.fn(),
    updateTheme: vi.fn(),
    updateLastOpenedFile: vi.fn(),
    updateSplitRatio: vi.fn(),
    updateSetting: vi.fn(),
    saveSettings: vi.fn(),
    flushSettings: mockFlushSettings,
    dropWindowSession: mockDropWindowSession,
  };
});

vi.mock("$lib/stores/viewer.svelte", () => ({
  viewerState: { theme: "github-dark" },
  setTheme: vi.fn(),
  getThemeType: () => "dark",
}));

vi.mock("$lib/utils/themes", () => ({
  applyTheme: vi.fn().mockResolvedValue(undefined),
  registerUserThemes: vi.fn(),
  getAllThemes: () => [],
  getThemeById: () => undefined,
  getThemeLabel: (id: string) => id,
}));

vi.mock("$lib/utils/markdown", () => ({
  renderMarkdown: vi.fn().mockResolvedValue({ html: "", frontmatter: null }),
}));

vi.mock("$lib/utils/theme-css", () => ({
  setTheme: vi.fn(),
}));

vi.mock("$lib/utils/scroll-sync", () => ({
  createScrollSync: vi.fn(() => ({
    destroy: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    updateViewerElement: vi.fn(),
  })),
}));

vi.mock("$lib/components/Editor/Editor.svelte", async () => ({
  default: (await import("./EditorStub.svelte")).default,
}));
vi.mock("$lib/components/Viewer/Viewer.svelte", async () => ({
  default: (await import("./ViewerStub.svelte")).default,
}));
vi.mock("$lib/components/Editor/EditorToolbar.svelte", () => ({
  default: () => "EditorToolbar",
}));
vi.mock("$lib/components/Viewer/ViewerToolbar.svelte", () => ({
  default: () => "ViewerToolbar",
}));
vi.mock("$lib/components/Layout/AppLayout.svelte", async () => ({
  default: (await import("./AppLayoutStub.svelte")).default,
}));
vi.mock("$lib/components/CommandPalette/CommandPalette.svelte", () => ({
  default: () => "CommandPalette",
}));
vi.mock("$lib/components/About/AboutDialog.svelte", () => ({
  default: () => "AboutDialog",
}));
vi.mock("$lib/components/Settings/SettingsDialog.svelte", async () => ({
  default: (await import("./SettingsDialogStub.svelte")).default,
}));
vi.mock("$lib/components/ConfirmDialog.svelte", () => ({
  default: () => "ConfirmDialog",
}));
vi.mock("$lib/components/Toaster.svelte", () => ({
  default: () => "Toaster",
}));

describe("+page.svelte", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetEditorStub();
    resetViewerStub();
    // The command registry appends and getCommand takes the first match:
    // without clearing, keyboard commands would keep firing the previous
    // test's (unmounted) page instance.
    clearCommands();
    mockInvoke.mockImplementation(defaultInvoke);
    mockReadFile.mockImplementation(async (path: string) => {
      mockFileState.currentFile = path;
      return "# doc";
    });
    mockFileState.currentFile = null;
    mockFileState.externallyModified = false;
    mockFileState.changeStatus = "unchanged";
    mockFileState.isReadOnly = null;
    mockFileState.forceSaveAs = false;
    mockFileState.currentFileMtime = null;
    mockFileState.currentFileSize = null;
    mockConfirmSaveDiscardCancel.mockResolvedValue("discard");
    mockConfirmOverwrite.mockResolvedValue(true);
    mockConfirmReload.mockResolvedValue(true);
    mockConfirmOk.mockResolvedValue(true);
    mockCheckExternalModification.mockResolvedValue("unchanged");
    settingsState.openTabs = [];
    settingsState.activeTab = 0;
    settingsState.lastOpenedFile = null;
    settingsState.windowSessions = {};
    for (const key of Object.keys(capturedHandlers))
      delete capturedHandlers[key];
    // Window.getAll must reset per test: the Quit tests stub extra windows,
    // and a leaked stub makes the quit gate wait on windows that are not
    // there (the rest of the suite then times out).
    vi.mocked(Window.getAll).mockImplementation(() => Promise.resolve([]));
    vi.mocked(hasUnsavedChanges).mockReturnValue(false);
  });

  it("restores the doc windows that were open at the last exit", async () => {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    settingsState.windowSessions = {
      main: { openTabs: [], activeTab: 0, theme: "github-dark", zoom: 1 },
      "doc-1": { openTabs: [], activeTab: 0, theme: "nord", zoom: 1 },
    };
    stubOpenedUrls([]);
    render(Page);

    // The saved doc window is recreated; main itself never is.
    await waitFor(() => {
      expect(WebviewWindow).toHaveBeenCalledWith(
        "doc-1",
        expect.objectContaining({ url: "/" }),
      );
    });
    expect(WebviewWindow).toHaveBeenCalledTimes(1);
  });

  it("scopes every addressed event listener to this window", async () => {
    stubOpenedUrls([]);
    render(Page);
    await waitFor(() => expect(capturedHandlers["open-file"]).toBeTruthy());
    const registration = (name: string) =>
      mockListen.mock.calls.find((c) => c[0] === name)?.[2];

    // A plain `listen` receives events even when they were `emitTo`'d to
    // another window — unscoped, a double-clicked file would open in every
    // window (and every window would toast about missing ones). These all
    // subscribe to this window's label only.
    expect(registration("open-file")).toEqual({ target: "main" });
    expect(registration("activate-tab")).toEqual({ target: "main" });
    expect(registration("missing-files")).toEqual({ target: "main" });
    expect(registration("transfer-tab")).toEqual({ target: "main" });
    expect(registration("quit-request")).toEqual({ target: "main" });
    // "window-ready" is the one deliberate broadcast: it is filtered by its
    // payload label instead (every window answers its own creator).
    expect(registration("window-ready")).toBeUndefined();
  });

  describe("tab transfers between windows", () => {
    const transferPayload = (over: Record<string, unknown> = {}) => ({
      id: "t1",
      from: "doc-1",
      to: "main",
      path: "/home/user/a.md",
      content: "# doc",
      saved: "# doc",
      viewMode: "split",
      splitRatio: 0.5,
      pending: false,
      file: {
        currentFile: "/home/user/a.md",
        currentFileMtime: 1,
        currentFileSize: 2,
        changeStatus: "unchanged",
        externallyModified: false,
        isReadOnly: false,
        forceSaveAs: false,
      },
      ...over,
    });

    async function fireTransfer(payload: Record<string, unknown>) {
      await waitFor(() =>
        expect(capturedHandlers["transfer-tab"]).toBeTruthy(),
      );
      await capturedHandlers["transfer-tab"]!({ payload });
    }

    it("ignores a transfer addressed to another window", async () => {
      stubOpenedUrls([]);
      render(Page);
      await waitFor(() =>
        expect(capturedHandlers["transfer-tab"]).toBeTruthy(),
      );
      const before = tabsState.tabs.length;

      await fireTransfer(transferPayload({ to: "doc-9", id: "t-x" }));

      expect(tabsState.tabs.length).toBe(before);
      // And it must not ack either — only the addressee answers.
      expect(vi.mocked(emitTo)).not.toHaveBeenCalled();
    });

    it("opens the transferred document as a tab and acks the sender", async () => {
      stubOpenedUrls([]);
      render(Page);
      await fireTransfer(transferPayload());

      // The fresh Untitled placeholder is replaced by the transfer.
      expect(tabsState.tabs.length).toBe(1);
      expect(tabPath(tabById(tabsState.activeId))).toBe("/home/user/a.md");
      await waitFor(() =>
        expect(vi.mocked(emitTo)).toHaveBeenCalledWith(
          "doc-1",
          "transfer-ack",
          expect.objectContaining({ accepted: true }),
        ),
      );
    });

    it("reuses the existing tab when the file is already open here (per-window dedupe)", async () => {
      settingsState.openTabs = [
        { path: "/home/user/a.md", viewMode: "split", splitRatio: 0.5 },
      ];
      stubOpenedUrls([]);
      render(Page);
      await waitFor(() =>
        expect(mockReadFile).toHaveBeenCalledWith("/home/user/a.md"),
      );

      await fireTransfer(transferPayload());

      const matching = tabsState.tabs.filter(
        (t) => tabPath(t) === "/home/user/a.md",
      );
      expect(matching.length).toBe(1); // no duplicate tab
      expect(matching[0].id).toBe(tabsState.activeId);
      await waitFor(() =>
        expect(vi.mocked(emitTo)).toHaveBeenCalledWith(
          "doc-1",
          "transfer-ack",
          expect.objectContaining({ accepted: true }),
        ),
      );
    });

    it("adopts unsaved changes into a clean existing tab", async () => {
      settingsState.openTabs = [
        { path: "/home/user/a.md", viewMode: "split", splitRatio: 0.5 },
        { path: "/home/user/b.md", viewMode: "split", splitRatio: 0.5 },
      ];
      settingsState.activeTab = 1; // b.md active, a.md parked and clean
      stubOpenedUrls([]);
      render(Page);
      await waitFor(() => expect(mockReadFile).toHaveBeenCalled());

      await fireTransfer(
        transferPayload({ content: "# doc\nunsaved work", saved: "# doc" }),
      );

      const matching = tabsState.tabs.filter(
        (t) => tabPath(t) === "/home/user/a.md",
      );
      expect(matching.length).toBe(1);
      expect(matching[0].content).toBe("# doc\nunsaved work"); // buffer kept
      await waitFor(() =>
        expect(vi.mocked(emitTo)).toHaveBeenCalledWith(
          "doc-1",
          "transfer-ack",
          expect.objectContaining({ accepted: true }),
        ),
      );
    });

    it("refuses a dirty transfer when the existing tab is dirty too", async () => {
      settingsState.openTabs = [
        { path: "/home/user/a.md", viewMode: "split", splitRatio: 0.5 },
        { path: "/home/user/b.md", viewMode: "split", splitRatio: 0.5 },
      ];
      settingsState.activeTab = 1;
      stubOpenedUrls([]);
      render(Page);
      await waitFor(() => expect(mockReadFile).toHaveBeenCalled());
      // The parked a.md tab has unsaved changes of its own.
      tabById(
        tabsState.tabs.find((t) => tabPath(t) === "/home/user/a.md")!.id,
      ).content = "my own draft";

      await fireTransfer(
        transferPayload({ content: "# other\ndraft", saved: "# other" }),
      );

      // No duplicate, nothing overwritten, and the sender is told to keep
      // its tab (accepted: false).
      expect(tabsState.tabs.length).toBe(2);
      await waitFor(() =>
        expect(vi.mocked(emitTo)).toHaveBeenCalledWith(
          "doc-1",
          "transfer-ack",
          expect.objectContaining({ accepted: false }),
        ),
      );
    });
  });

  describe("Quit All", () => {
    it("answers a quit request with this window's gate verdict", async () => {
      stubOpenedUrls([]);
      render(Page);
      await waitFor(() =>
        expect(capturedHandlers["quit-request"]).toBeTruthy(),
      );
      vi.mocked(hasUnsavedChanges).mockReturnValue(true);
      mockConfirmSaveDiscardCancel.mockResolvedValue("cancel");

      await capturedHandlers["quit-request"]!({
        payload: { id: "q1", from: "doc-1", to: "main" },
      });

      await waitFor(() =>
        expect(vi.mocked(emitTo)).toHaveBeenCalledWith(
          "doc-1",
          "quit-response",
          {
            id: "q1",
            ok: false,
          },
        ),
      );
    });

    it("flushes its session before agreeing to quit", async () => {
      stubOpenedUrls([]);
      render(Page);
      await waitFor(() =>
        expect(capturedHandlers["quit-request"]).toBeTruthy(),
      );

      await capturedHandlers["quit-request"]!({
        payload: { id: "q2", from: "doc-1", to: "main" },
      });

      await waitFor(() =>
        expect(vi.mocked(emitTo)).toHaveBeenCalledWith(
          "doc-1",
          "quit-response",
          {
            id: "q2",
            ok: true,
          },
        ),
      );
      expect(mockFlushSettings).toHaveBeenCalled();
    });

    it("ignores a quit request addressed to another window", async () => {
      stubOpenedUrls([]);
      render(Page);
      await waitFor(() =>
        expect(capturedHandlers["quit-request"]).toBeTruthy(),
      );

      await capturedHandlers["quit-request"]!({
        payload: { id: "q3", from: "doc-1", to: "doc-9" },
      });

      expect(vi.mocked(emitTo)).not.toHaveBeenCalled();
    });

    it("quits once every window agrees", async () => {
      stubOpenedUrls([]);
      render(Page);
      vi.mocked(Window.getAll).mockResolvedValue([
        { label: "main" },
        { label: "doc-1" },
      ] as never);

      getCommand("file.quit")!.run();
      await waitFor(() =>
        expect(vi.mocked(emitTo)).toHaveBeenCalledWith(
          "doc-1",
          "quit-request",
          expect.objectContaining({ to: "doc-1" }),
        ),
      );
      // The other window's gate answers ok → the app exits.
      const id = (
        vi
          .mocked(emitTo)
          .mock.calls.find((c) => c[1] === "quit-request")![2] as {
          id: string;
        }
      ).id;
      await capturedHandlers["quit-response"]!({ payload: { id, ok: true } });

      await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("quit_app"));

      // The initiator settles its own write AFTER the gate walk, not only
      // before it: the walk is interactive and this window stays live and
      // usable throughout, so an earlier-only flush would lose whatever
      // changed while it was in progress.
      expect(mockFlushSettings).toHaveBeenCalled();
      const lastFlush = mockFlushSettings.mock.invocationCallOrder.at(-1)!;
      const quitAt =
        mockInvoke.mock.invocationCallOrder[
          mockInvoke.mock.calls.findIndex((c) => c[0] === "quit_app")
        ];
      expect(lastFlush).toBeLessThan(quitAt);
    });

    it("aborts the quit when a window cancels", async () => {
      stubOpenedUrls([]);
      render(Page);
      vi.mocked(Window.getAll).mockResolvedValue([
        { label: "main" },
        { label: "doc-1" },
      ] as never);

      getCommand("file.quit")!.run();
      await waitFor(() =>
        expect(vi.mocked(emitTo)).toHaveBeenCalledWith(
          "doc-1",
          "quit-request",
          expect.objectContaining({ to: "doc-1" }),
        ),
      );
      const id = (
        vi
          .mocked(emitTo)
          .mock.calls.find((c) => c[1] === "quit-request")![2] as {
          id: string;
        }
      ).id;
      await capturedHandlers["quit-response"]!({ payload: { id, ok: false } });
      await new Promise((r) => setTimeout(r, 30));

      expect(mockInvoke).not.toHaveBeenCalledWith("quit_app");
    });
  });

  describe("Close Window", () => {
    it("keeps the session when only the transient print window is left", async () => {
      stubOpenedUrls([]);
      render(Page);
      vi.mocked(Window.getAll).mockResolvedValue([
        { label: "main" },
        { label: "print" },
      ] as never);

      getCommand("window.close")!.run();
      await waitFor(() => expect(mockFlushSettings).toHaveBeenCalled());

      // The print window is not a document window. This is the last real one,
      // so its tabs are the "tabs come back next time" session.
      expect(mockDropWindowSession).not.toHaveBeenCalled();
    });

    it("drops the session when another document window remains", async () => {
      stubOpenedUrls([]);
      render(Page);
      vi.mocked(Window.getAll).mockResolvedValue([
        { label: "main" },
        { label: "doc-1" },
      ] as never);

      getCommand("window.close")!.run();
      await waitFor(() => expect(mockDropWindowSession).toHaveBeenCalled());

      // A window explicitly closed while others live must not come back — and
      // must not flush its tabs into the session on the way out either.
      expect(mockFlushSettings).not.toHaveBeenCalled();
    });
  });

  it("opens the initial file reported by Tauri on mount", async () => {
    stubOpenedUrls(["/home/user/initial.md"]);
    render(Page);
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("opened_urls");
    });
    expect(mockReadFile).toHaveBeenCalledWith("/home/user/initial.md");
    expect(tabsState.tabs.map(tabPath)).toEqual(["/home/user/initial.md"]);
  });

  it("renders without errors", async () => {
    const { container } = render(Page);
    await waitFor(() => {
      expect(container).toBeTruthy();
    });
  });

  it("does not call saveFile when there are no unsaved changes and no external modifications", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(false);
    mockFileState.currentFile = "/test/file.md";
    mockFileState.externallyModified = false;

    render(Page);
    await fireEvent.keyDown(window, { key: "s", ctrlKey: true });

    await waitFor(() => {
      expect(mockSaveFile).not.toHaveBeenCalled();
    });
  });

  it("calls saveFile when there are unsaved changes", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
    mockFileState.currentFile = "/test/file.md";
    mockFileState.externallyModified = false;

    render(Page);
    await fireEvent.keyDown(window, { code: "KeyS", ctrlKey: true });

    await waitFor(() => {
      expect(mockSaveFile).toHaveBeenCalledWith(
        "/test/file.md",
        expect.any(String),
      );
    });
  });

  it("calls saveFile when file is externally modified even without unsaved changes", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(false);
    mockFileState.currentFile = "/test/file.md";
    mockFileState.changeStatus = "modified";
    mockCheckExternalModification.mockResolvedValue("modified");

    render(Page);
    await fireEvent.keyDown(window, { code: "KeyS", ctrlKey: true });

    await waitFor(() => {
      expect(mockSaveFile).toHaveBeenCalled();
    });
  });

  it("triggers Save As on Ctrl+Shift+S with uppercase key", async () => {
    mockShowSaveDialog.mockResolvedValueOnce("/test/new-file.md");
    render(Page);
    await fireEvent.keyDown(window, {
      code: "KeyS",
      ctrlKey: true,
      shiftKey: true,
    });

    await waitFor(() => {
      expect(mockShowSaveDialog).toHaveBeenCalled();
    });
  });

  it("triggers Save As on Ctrl+Shift+S with lowercase key (macOS compat)", async () => {
    mockShowSaveDialog.mockResolvedValueOnce("/test/new-file.md");
    render(Page);
    await fireEvent.keyDown(window, {
      code: "KeyS",
      ctrlKey: true,
      shiftKey: true,
    });

    await waitFor(() => {
      expect(mockShowSaveDialog).toHaveBeenCalled();
    });
  });

  it("does not trigger Save As on Ctrl+S without Shift", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(false);
    mockFileState.currentFile = "/test/file.md";
    render(Page);
    await fireEvent.keyDown(window, { key: "s", ctrlKey: true });

    await waitFor(() => {
      expect(mockShowSaveDialog).not.toHaveBeenCalled();
    });
  });

  it("triggers Quit All on Ctrl+Q", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(false);
    render(Page);
    await fireEvent.keyDown(window, { code: "KeyQ", ctrlKey: true });

    // Quit All keeps every window's session and exits the app.
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("quit_app");
    });
  });

  it("opens a new tab on Ctrl+N without an unsaved-changes prompt", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
    render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });

    await waitFor(() => expect(tabsState.tabs).toHaveLength(2));
    expect(mockConfirmSaveDiscardCancel).not.toHaveBeenCalled();
  });

  it("opens the Settings dialog from settings.open and closes it", async () => {
    render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    expect(screen.queryByTestId("settings-dialog")).not.toBeInTheDocument();

    getCommand("settings.open")!.run();
    await waitFor(() =>
      expect(screen.getByTestId("settings-dialog")).toBeInTheDocument(),
    );

    await fireEvent.click(
      screen.getByRole("button", { name: "Close settings" }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("settings-dialog")).not.toBeInTheDocument(),
    );
  });

  it("blocks global document shortcuts while the Settings dialog is open", async () => {
    render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    getCommand("settings.open")!.run();
    await waitFor(() =>
      expect(screen.getByTestId("settings-dialog")).toBeInTheDocument(),
    );

    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(tabsState.tabs).toHaveLength(1);

    await fireEvent.click(
      screen.getByRole("button", { name: "Close settings" }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("settings-dialog")).not.toBeInTheDocument(),
    );
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await waitFor(() => expect(tabsState.tabs).toHaveLength(2));
  });

  it("blocks global document shortcuts while the About dialog is open", async () => {
    render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    getCommand("help.about")!.run();
    await new Promise((r) => setTimeout(r, 0));

    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(tabsState.tabs).toHaveLength(1);
  });

  it("restores saved tabs, reading only the active tab's file", async () => {
    settingsState.openTabs = [
      { path: "/a/one.md", viewMode: "split", splitRatio: 0.5 },
      { path: "/b/two.md", viewMode: "viewer", splitRatio: 0.3 },
    ];
    settingsState.activeTab = 1;
    mockReadFile.mockResolvedValue("# two");
    render(Page);

    await waitFor(() => expect(mockReadFile).toHaveBeenCalledWith("/b/two.md"));
    expect(mockReadFile).toHaveBeenCalledTimes(1);
    // waitFor: the phantom first tab is dropped only after the active tab's
    // file read resolves.
    await waitFor(() =>
      expect(tabsState.tabs.map((t) => t.file.currentFile)).toEqual([
        "/a/one.md",
        "/b/two.md",
      ]),
    );
    mockReadFile.mockResolvedValue(null);
  });

  it("parks a scroll anchor per tab and restores it on return", async () => {
    render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await waitFor(() => expect(tabsState.tabs).toHaveLength(2));

    // The outgoing tab is parked with the anchor captured from the visible
    // pane; a fresh tab has none and starts at the top.
    const parkedAnchor = tabsState.tabs[0].anchor;
    expect(parkedAnchor).toEqual({
      line: expect.any(Number),
      fraction: expect.any(Number),
    });
    expect(viewerStub.calls.map((c) => c.name)).toContain("scrollToTop");
    const swapCalls = () =>
      editorStub.calls.filter((c) => c.name === "swapState");
    expect(swapCalls()[0]?.args[2]).toBeUndefined();

    // Returning to it restores the parked anchor instead of re-centering.
    await fireEvent.click(screen.getAllByRole("tab")[0]);
    await waitFor(() => expect(tabsState.activeId).toBe(tabsState.tabs[0].id));
    await waitFor(() =>
      expect(
        viewerStub.calls.some(
          (c) => c.name === "restoreViewportAnchor" && c.args[0] != null,
        ),
      ).toBe(true),
    );
    const restore = viewerStub.calls.find(
      (c) => c.name === "restoreViewportAnchor",
    );
    expect(restore?.args[0]).toEqual(parkedAnchor);
    expect(swapCalls().at(-1)?.args[2]).toEqual({ centerCursor: false });
  });

  it("repositions the pane that becomes visible on a view-mode switch", async () => {
    render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));

    // split -> viewer -> editor -> split: the viewer becomes visible again
    // on the last switch and must be repositioned to match the editor, not
    // left stale at the top.
    for (let i = 0; i < 3; i++) {
      await fireEvent.keyDown(window, {
        code: "KeyV",
        ctrlKey: true,
        shiftKey: true,
      });
    }

    await waitFor(() =>
      expect(viewerStub.calls.some((c) => c.name === "ensureRendered")).toBe(
        true,
      ),
    );
    const restore = viewerStub.calls.find(
      (c) => c.name === "restoreViewportAnchor",
    );
    expect(restore?.args[0]).toEqual({
      line: expect.any(Number),
      fraction: expect.any(Number),
    });
  });

  it("asks about every tab with unsaved changes on Quit", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
    render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await waitFor(() => expect(tabsState.tabs).toHaveLength(2));
    // Parked tabs compare content "" against the saved baseline "x" → dirty.
    tabsState.tabs[0].saved = "x";
    vi.mocked(getSavedContent).mockReturnValue("x");
    // Give both tabs file paths so each prompt names its document.
    tabsState.tabs[0].file.currentFile = "/a/one.md";
    tabsState.tabs[1].file.currentFile = "/b/two.md";
    mockFileState.currentFile = "/b/two.md";

    await fireEvent.keyDown(window, { code: "KeyQ", ctrlKey: true });

    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("quit_app"));
    expect(mockConfirmSaveDiscardCancel).toHaveBeenCalledTimes(2);
    // Each dialog is titled with the document it concerns.
    expect(mockConfirmSaveDiscardCancel.mock.calls.map((c) => c[2])).toEqual([
      "one.md",
      "two.md",
    ]);
    expect(mockConfirmSaveDiscardCancel.mock.calls.map((c) => c[0])).toEqual([
      MSG.exitUnsaved,
      MSG.exitUnsaved,
    ]);
    vi.mocked(getSavedContent).mockReturnValue("");
  });

  it("names the document in the unsaved-changes prompt when closing a tab", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
    const { getByLabelText } = render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await waitFor(() => expect(tabsState.tabs).toHaveLength(2));
    // The first tab is parked now, so its label tracks its own reactive path.
    tabsState.tabs[0].file.currentFile = "/a/one.md";
    // Parked tabs compare content "" against the saved baseline "x" → dirty.
    tabsState.tabs[0].saved = "x";

    const close = await waitFor(() => getByLabelText("Close one.md"));
    await fireEvent.click(close);

    await waitFor(() =>
      expect(mockConfirmSaveDiscardCancel).toHaveBeenCalledWith(
        MSG.closeTabUnsaved,
        "warning",
        "one.md",
      ),
    );
  });

  it("Close Other Tabs keeps the clicked tab and prompts per unsaved tab", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
    const { getByLabelText } = render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await waitFor(() => expect(tabsState.tabs).toHaveLength(3));
    // Parked tabs compare content "" against the saved baseline "x" → dirty.
    tabsState.tabs[0].file.currentFile = "/a/one.md";
    tabsState.tabs[1].file.currentFile = "/b/two.md";
    tabsState.tabs[2].file.currentFile = "/c/three.md";
    mockFileState.currentFile = "/c/three.md";
    tabsState.tabs[1].saved = "x";
    tabsState.tabs[2].saved = "x";

    // The close button's event bubbles to the tab, which owns the menu.
    const close = await waitFor(() => getByLabelText("Close one.md"));
    await fireEvent.contextMenu(close);
    await fireEvent.click(
      screen.getByRole("menuitem", { name: /^Close Other Tabs$/ }),
    );

    await waitFor(() => expect(tabsState.tabs).toHaveLength(1));
    expect(tabsState.tabs[0].file.currentFile).toBe("/a/one.md"); // the clicked one
    expect(mockConfirmSaveDiscardCancel).toHaveBeenCalledTimes(2);
  });

  it("Close Other Tabs aborts the batch on Cancel and keeps the rest open", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
    mockConfirmSaveDiscardCancel.mockResolvedValueOnce("cancel");
    const { getByLabelText } = render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await waitFor(() => expect(tabsState.tabs).toHaveLength(3));
    tabsState.tabs[0].file.currentFile = "/a/one.md";
    tabsState.tabs[1].saved = "x";
    tabsState.tabs[2].saved = "x";

    const close = await waitFor(() => getByLabelText("Close one.md"));
    await fireEvent.contextMenu(close);
    await fireEvent.click(
      screen.getByRole("menuitem", { name: /^Close Other Tabs$/ }),
    );

    await waitFor(() =>
      expect(mockConfirmSaveDiscardCancel).toHaveBeenCalledTimes(1),
    );
    // The cancelled tab and everything after it stay open.
    expect(tabsState.tabs).toHaveLength(3);
  });

  it("Close Tabs to the Right closes the tabs after the clicked one", async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(false);
    const { getByLabelText } = render(Page);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("opened_urls"));
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await fireEvent.keyDown(window, { code: "KeyN", ctrlKey: true });
    await waitFor(() => expect(tabsState.tabs).toHaveLength(3));
    tabsState.tabs[0].file.currentFile = "/a/one.md";

    const close = await waitFor(() => getByLabelText("Close one.md"));
    await fireEvent.contextMenu(close);
    await fireEvent.click(
      screen.getByRole("menuitem", { name: /^Close Tabs to the Right$/ }),
    );

    await waitFor(() => expect(tabsState.tabs).toHaveLength(1));
    expect(tabsState.tabs[0].file.currentFile).toBe("/a/one.md");
    expect(mockConfirmSaveDiscardCancel).not.toHaveBeenCalled(); // clean tabs
  });

  it("zooms in on Ctrl+= and Ctrl++ (character-based, layout-safe)", async () => {
    settingsState.zoomLevel = 1;
    render(Page);
    await fireEvent.keyDown(window, { key: "=", ctrlKey: true });

    await waitFor(() => {
      expect(mockSetZoom).toHaveBeenCalledWith(1.1);
    });

    await fireEvent.keyDown(window, { key: "+", ctrlKey: true });
    await waitFor(() => {
      expect(mockSetZoom).toHaveBeenCalledWith(1.25);
    });
  });

  it("zooms out on Ctrl+-", async () => {
    settingsState.zoomLevel = 1;
    render(Page);
    await fireEvent.keyDown(window, { key: "-", ctrlKey: true });

    await waitFor(() => {
      expect(mockSetZoom).toHaveBeenCalledWith(0.9);
    });
  });

  it("resets zoom on Ctrl+0", async () => {
    settingsState.zoomLevel = 1;
    render(Page);
    await fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    await waitFor(() => {
      expect(mockSetZoom).toHaveBeenCalledWith(1.1);
    });

    await fireEvent.keyDown(window, { key: "0", ctrlKey: true });
    await waitFor(() => {
      expect(mockSetZoom).toHaveBeenLastCalledWith(1);
    });
  });

  it("opens each command-line file in its own tab and activates the first", async () => {
    stubOpenedUrls(["/a/one.md", "/b/two.md"]);
    render(Page);

    await waitFor(() =>
      expect(tabsState.tabs.map(tabPath)).toEqual(["/a/one.md", "/b/two.md"]),
    );
    expect(mockReadFile).toHaveBeenCalledWith("/a/one.md");
    expect(mockReadFile).toHaveBeenCalledWith("/b/two.md");
    // The first command-line file is the primary document.
    expect(tabsState.activeId).toBe(tabsState.tabs[0].id);
  });

  it("opens a file listed twice on the command line only once", async () => {
    stubOpenedUrls(["/a/one.md", "/a/one.md"]);
    render(Page);

    await waitFor(() =>
      expect(tabsState.tabs.map(tabPath)).toEqual(["/a/one.md"]),
    );
    expect(mockReadFile).toHaveBeenCalledTimes(1);
  });

  it("opens a command-line file only once when it is also restored from a previous session", async () => {
    settingsState.openTabs = [
      { path: "/a/one.md", viewMode: "split", splitRatio: 0.5 },
      { path: "/b/two.md", viewMode: "split", splitRatio: 0.5 },
    ];
    settingsState.activeTab = 0;
    stubOpenedUrls(["/a/one.md"]);
    render(Page);

    await waitFor(() =>
      expect(tabsState.tabs.map(tabPath)).toEqual(["/a/one.md", "/b/two.md"]),
    );
    // The restored tab is reused: the file is read exactly once.
    expect(mockReadFile).toHaveBeenCalledTimes(1);
    expect(mockReadFile).toHaveBeenCalledWith("/a/one.md");
    expect(tabsState.activeId).toBe(tabsState.tabs[0].id);
  });

  it("restores a file persisted twice as a single tab", async () => {
    settingsState.openTabs = [
      { path: "/a/one.md", viewMode: "split", splitRatio: 0.5 },
      { path: "/a/one.md", viewMode: "viewer", splitRatio: 0.3 },
    ];
    settingsState.activeTab = 0;
    render(Page);

    await waitFor(() =>
      expect(tabsState.tabs.map(tabPath)).toEqual(["/a/one.md"]),
    );
    expect(mockReadFile).toHaveBeenCalledTimes(1);
  });

  it("reuses the first tab for a command-line file instead of leaving a phantom tab", async () => {
    // fileState starts with the stale lastOpenedFile handle (store init).
    settingsState.lastOpenedFile = "/old.md";
    mockFileState.currentFile = "/old.md";
    stubOpenedUrls(["/new.md"]);
    render(Page);

    await waitFor(() => expect(mockReadFile).toHaveBeenCalledWith("/new.md"));
    // Only the command-line file's tab exists; no phantom "/old.md" tab.
    expect(tabsState.tabs.map(tabPath)).toEqual(["/new.md"]);
    expect(tabsState.activeId).toBe(tabsState.tabs[0].id);
  });

  it("opens a command-line file that is also the persisted last file once", async () => {
    settingsState.lastOpenedFile = "/a/one.md";
    mockFileState.currentFile = "/a/one.md";
    stubOpenedUrls(["/a/one.md"]);
    render(Page);

    // Without dropping the stale handle first, the empty first tab is
    // mistaken for the open file and the read never happens.
    await waitFor(() => expect(mockReadFile).toHaveBeenCalledWith("/a/one.md"));
    expect(mockReadFile).toHaveBeenCalledTimes(1);
    expect(tabsState.tabs.map(tabPath)).toEqual(["/a/one.md"]);
    expect(tabsState.activeId).toBe(tabsState.tabs[0].id);
  });

  it("reports all missing command-line files in one error toast", async () => {
    stubOpenedUrls(["/a/one.md"], ["/nope1.md", "/nope2.md"]);
    render(Page);

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        MSG.filesNotFound,
        "/nope1.md\n/nope2.md",
        10_000,
      ),
    );
    // The file that exists still opens.
    expect(tabsState.tabs.map(tabPath)).toEqual(["/a/one.md"]);
  });

  it("reports a single missing command-line file with the singular message", async () => {
    stubOpenedUrls([], ["/nope.md"]);
    render(Page);

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        MSG.fileNotFound,
        "/nope.md",
        10_000,
      ),
    );
    expect(mockReadFile).not.toHaveBeenCalled();
  });

  it("offers reload when the active file was genuinely modified on disk", async () => {
    settingsState.openTabs = [
      { path: "/r/Rendering-All.md", viewMode: "split", splitRatio: 0.5 },
    ];
    settingsState.activeTab = 0;
    stubOpenedUrls(["/s/Simple.md", "/r/Rendering-All.md"]);
    mockCheckExternalModification.mockResolvedValue("modified");
    render(Page);

    await waitFor(() =>
      expect(mockConfirmReload).toHaveBeenCalledWith(
        MSG.externalModifiedClean,
        false,
      ),
    );
  });

  it("does not flag a freshly opened file when a tab switch races the disk check", async () => {
    settingsState.openTabs = [
      { path: "/r/Rendering-All.md", viewMode: "split", splitRatio: 0.5 },
    ];
    settingsState.activeTab = 0;
    stubOpenedUrls(["/s/Simple.md", "/r/Rendering-All.md"]);
    let resolveCheck: (status: string) => void = () => {};
    mockCheckExternalModification.mockImplementation(
      () => new Promise((r) => (resolveCheck = r)),
    );
    render(Page);

    // Startup switches across loaded tabs: restore Rendering-All, open
    // Simple, switch to the restored Rendering-All tab (dedupe) and back to
    // Simple (primary file). The disk check starts on Rendering-All and its
    // result is still in flight when the switch to Simple lands.
    await waitFor(() =>
      expect(mockCheckExternalModification).toHaveBeenCalled(),
    );
    await waitFor(() =>
      expect(tabsState.activeId).toBe(
        tabsState.tabs.find((t) => tabPath(t) === "/s/Simple.md")!.id,
      ),
    );

    resolveCheck("modified");
    await new Promise((r) => setTimeout(r, 20));
    // The stale verdict must not surface against the newly opened file.
    expect(mockConfirmReload).not.toHaveBeenCalled();
    expect(mockFileState.changeStatus).toBe("unchanged");
    expect(mockFileState.externallyModified).toBe(false);
  });
});
