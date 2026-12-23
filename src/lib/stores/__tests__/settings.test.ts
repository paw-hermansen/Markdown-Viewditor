import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockStore = {
  get: vi.fn(),
  set: vi.fn(),
  save: vi.fn(),
};

const { mockWindow, mockGetCurrentWindow } = vi.hoisted(() => ({
  mockWindow: { label: "main" as string },
  mockGetCurrentWindow: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-store", () => ({
  Store: {
    load: vi.fn(() => Promise.resolve(mockStore)),
  },
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: mockGetCurrentWindow,
}));

import {
  settingsState,
  updateViewMode,
  updateTheme,
  updateLastOpenedFile,
  updateSplitRatio,
  updateSetting,
  loadSettings,
  saveSettings,
  flushSettings,
  dropWindowSession,
  getSessionSnapshot,
} from "../settings.svelte";
import {
  presetFor,
  registerFeatureDetectors,
  unregisterFeatureDetector,
  type FeatureDetector,
} from "$lib/utils/markdown-levels";

describe("settings store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockWindow.label = "main";
    // Reset per test: the "label cannot be read" cases replace this.
    mockGetCurrentWindow.mockImplementation(() => mockWindow);
    settingsState.viewMode = "split";
    settingsState.editorFontSize = 14;
    settingsState.editorFontFamily = "'JetBrains Mono', 'Fira Code', monospace";
    settingsState.editorLineNumbers = true;
    settingsState.editorWordWrap = false;
    settingsState.viewerTheme = "github-dark";
    settingsState.splitRatio = 0.5;
    settingsState.lastOpenedFile = null;
    settingsState.markdownLevel = "advanced";
    settingsState.enabledFeatures = presetFor("advanced");
    settingsState.exportConfirmDismissed = false;
    settingsState.zoomLevel = 1;
    settingsState.windowSessions = {};
    settingsState.openTabs = [];
    settingsState.activeTab = 0;
  });

  describe("updateViewMode", () => {
    it("should update viewMode in state", () => {
      updateViewMode("editor");
      expect(settingsState.viewMode).toBe("editor");
    });

    it("should accept viewer mode", () => {
      updateViewMode("viewer");
      expect(settingsState.viewMode).toBe("viewer");
    });

    it("should accept split mode", () => {
      updateViewMode("editor");
      updateViewMode("split");
      expect(settingsState.viewMode).toBe("split");
    });
  });

  describe("updateTheme", () => {
    it("should update viewerTheme in state", () => {
      updateTheme("monokai");
      expect(settingsState.viewerTheme).toBe("monokai");
    });
  });

  describe("updateLastOpenedFile", () => {
    it("should update lastOpenedFile in state", () => {
      updateLastOpenedFile("/test.md");
      expect(settingsState.lastOpenedFile).toBe("/test.md");
    });

    it("should accept null to clear lastOpenedFile", () => {
      updateLastOpenedFile("/test.md");
      updateLastOpenedFile(null);
      expect(settingsState.lastOpenedFile).toBeNull();
    });
  });

  describe("updateSplitRatio", () => {
    it("should update splitRatio in state", () => {
      updateSplitRatio(0.7);
      expect(settingsState.splitRatio).toBe(0.7);
    });

    it("should clamp ratio to minimum 0.2", () => {
      updateSplitRatio(0.1);
      expect(settingsState.splitRatio).toBe(0.2);
    });

    it("should clamp ratio to maximum 0.8", () => {
      updateSplitRatio(0.9);
      expect(settingsState.splitRatio).toBe(0.8);
    });

    it("should accept boundary values", () => {
      updateSplitRatio(0.2);
      expect(settingsState.splitRatio).toBe(0.2);
      updateSplitRatio(0.8);
      expect(settingsState.splitRatio).toBe(0.8);
    });
  });

  describe("updateSetting", () => {
    it("should update a generic setting", () => {
      updateSetting("editorFontSize", 18);
      expect(settingsState.editorFontSize).toBe(18);
    });

    it("should update editorWordWrap", () => {
      updateSetting("editorWordWrap", true);
      expect(settingsState.editorWordWrap).toBe(true);
    });

    it("should update editorLineNumbers", () => {
      updateSetting("editorLineNumbers", false);
      expect(settingsState.editorLineNumbers).toBe(false);
    });

    it("should update markdownLevel", () => {
      updateSetting("markdownLevel", "basic");
      expect(settingsState.markdownLevel).toBe("basic");
    });

    it("should update enabledFeatures", () => {
      updateSetting("enabledFeatures", ["tables"]);
      expect(settingsState.enabledFeatures).toEqual(["tables"]);
    });

    it("should update zoomLevel", () => {
      updateSetting("zoomLevel", 1.25);
      expect(settingsState.zoomLevel).toBe(1.25);
    });
  });

  describe("markdown level defaults", () => {
    it("defaults to the advanced preset", () => {
      expect(settingsState.markdownLevel).toBe("advanced");
      expect(settingsState.enabledFeatures).toEqual(presetFor("advanced"));
    });

    it("loads saved markdownLevel and enabledFeatures over defaults", async () => {
      mockStore.get.mockResolvedValue({
        markdownLevel: "basic",
        enabledFeatures: [],
      });
      await loadSettings();
      expect(settingsState.markdownLevel).toBe("basic");
      expect(settingsState.enabledFeatures).toEqual([]);
    });

    it("fills in advanced defaults when saved settings omit the new keys", async () => {
      mockStore.get.mockResolvedValue({ viewMode: "editor" });
      await loadSettings();
      expect(settingsState.markdownLevel).toBe("advanced");
      expect(settingsState.enabledFeatures).toEqual(presetFor("advanced"));
    });

    it("heals a stale preset feature set on load (toggles added since it was saved)", async () => {
      mockStore.get.mockResolvedValue({
        markdownLevel: "advanced",
        enabledFeatures: ["tables"],
      });
      await loadSettings();
      expect(settingsState.enabledFeatures).toEqual(presetFor("advanced"));
    });

    it("preserves a custom feature set on load", async () => {
      mockStore.get.mockResolvedValue({
        markdownLevel: "custom",
        enabledFeatures: ["tables"],
      });
      await loadSettings();
      expect(settingsState.markdownLevel).toBe("custom");
      expect(settingsState.enabledFeatures).toEqual(["tables"]);
    });
  });

  describe("preset sets track the detector registry", () => {
    const fakeDetector: FeatureDetector = {
      id: "fake-ext",
      label: "Fake Ext",
      presets: { github: true, advanced: true },
      detect: () => [],
    };

    afterEach(() => {
      unregisterFeatureDetector("fake-ext");
    });

    it("extends enabledFeatures when a detector registers after load (first start)", () => {
      // Reproduces the first-start bug: the preset set is snapshotted before
      // extension detectors register, leaving preset levels incomplete.
      settingsState.markdownLevel = "advanced";
      settingsState.enabledFeatures = presetFor("advanced");
      expect(settingsState.enabledFeatures).not.toContain("fake-ext");

      registerFeatureDetectors(fakeDetector);

      expect(settingsState.enabledFeatures).toContain("fake-ext");
      expect(settingsState.enabledFeatures).toEqual(presetFor("advanced"));
    });

    it("shrinks enabledFeatures when a detector is unregistered again", () => {
      settingsState.markdownLevel = "advanced";
      registerFeatureDetectors(fakeDetector);
      expect(settingsState.enabledFeatures).toContain("fake-ext");

      unregisterFeatureDetector("fake-ext");

      expect(settingsState.enabledFeatures).not.toContain("fake-ext");
      expect(settingsState.enabledFeatures).toEqual(presetFor("advanced"));
    });

    it("leaves custom feature sets untouched when detectors register", () => {
      settingsState.markdownLevel = "custom";
      settingsState.enabledFeatures = ["tables"];

      registerFeatureDetectors(fakeDetector);

      expect(settingsState.enabledFeatures).toEqual(["tables"]);
    });
  });

  describe("loadSettings", () => {
    it("should load saved settings from store", async () => {
      mockStore.get.mockResolvedValue({
        viewMode: "editor",
        editorFontSize: 16,
        viewerTheme: "monokai",
        zoomLevel: 1.25,
      });

      await loadSettings();

      expect(settingsState.viewMode).toBe("editor");
      expect(settingsState.editorFontSize).toBe(16);
      expect(settingsState.viewerTheme).toBe("monokai");
      expect(settingsState.zoomLevel).toBe(1.25);
    });

    it("should keep defaults when no saved settings", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      mockStore.get.mockResolvedValue(null);

      await loadSettings();

      expect(settingsState.viewMode).toBe("split");
      expect(settingsState.editorFontSize).toBe(14);
      expect(settingsState.zoomLevel).toBe(1);
      // An empty store is "no settings", not a pre-multi-window blob. It must
      // not throw inside the session migration and take the whole load down
      // with it (which left `windowLabel` unset and skipped the session).
      expect(errorSpy).not.toHaveBeenCalled();
      errorSpy.mockRestore();
    });

    it("should handle store load error gracefully", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const { Store } = await import("@tauri-apps/plugin-store");
      vi.mocked(Store.load).mockRejectedValueOnce(new Error("store error"));

      await loadSettings();

      expect(settingsState.viewMode).toBe("split");
      errorSpy.mockRestore();
    });
  });

  describe("getSessionSnapshot", () => {
    it("returns the loaded session, not the live openTabs mirror", async () => {
      mockStore.get.mockResolvedValue({
        windowSessions: {
          main: {
            openTabs: [
              { path: "/a.md", viewMode: "split", splitRatio: 0.5 },
              { path: "/b.md", viewMode: "viewer", splitRatio: 0.3 },
            ],
            activeTab: 1,
            theme: "github-dark",
            zoom: 1,
          },
        },
      });
      await loadSettings();

      // The tab-persist effect rewrites the live mirror on its first flush,
      // before the startup restore has read it. That write used to eat the
      // saved session; the snapshot must survive it.
      updateSetting("openTabs", []);
      updateSetting("activeTab", 0);

      expect(settingsState.openTabs).toEqual([]);
      expect(getSessionSnapshot()).toEqual({
        openTabs: [
          { path: "/a.md", viewMode: "split", splitRatio: 0.5 },
          { path: "/b.md", viewMode: "viewer", splitRatio: 0.3 },
        ],
        activeTab: 1,
      });
    });

    it("is empty in a window that has no session of its own", async () => {
      mockStore.get.mockResolvedValue({
        windowSessions: {
          main: {
            openTabs: [
              { path: "/main.md", viewMode: "split", splitRatio: 0.5 },
            ],
            activeTab: 0,
            theme: "github-dark",
            zoom: 1,
          },
        },
      });
      mockWindow.label = "doc-1";
      await loadSettings();

      // A fresh doc window restores nothing — and must not inherit main's.
      expect(getSessionSnapshot()).toEqual({ openTabs: [], activeTab: 0 });
      expect(settingsState.openTabs).toEqual([]);
    });
  });

  describe("a window that cannot name itself", () => {
    const mainTabs = [{ path: "/main.md", viewMode: "split", splitRatio: 0.5 }];
    const mainSession = {
      openTabs: mainTabs,
      activeTab: 0,
      theme: "github-dark",
      zoom: 1,
    };

    /** Simulate a window whose label cannot be read (utils/window-label.ts). */
    function unlabeledWindow() {
      mockGetCurrentWindow.mockImplementation(() => {
        throw new TypeError("no webview metadata");
      });
    }

    it("persists the global settings but claims no session slot", async () => {
      mockStore.get.mockResolvedValue({
        openTabs: mainTabs,
        activeTab: 0,
        viewerTheme: "github-dark",
        zoomLevel: 1,
        windowSessions: { main: mainSession },
      });
      unlabeledWindow();
      await loadSettings();

      // This window is working on its own document. A guessed "main" here is
      // exactly how that tab ends up in main's session slot.
      updateSetting("openTabs", [
        { path: "/mine.md", viewMode: "split", splitRatio: 0.5 },
      ]);
      updateSetting("editorFontSize", 18);
      await flushSettings();

      const written = mockStore.set.mock.calls.at(-1)![1] as Record<
        string,
        unknown
      >;
      // The global key reaches disk...
      expect(written.editorFontSize).toBe(18);
      // ...but main's session and mirrors are untouched, because this window
      // claimed no slot to write into.
      expect(written.windowSessions).toEqual({ main: mainSession });
      expect(written.openTabs).toEqual(mainTabs);
      expect(written.activeTab).toBe(0);
    });

    it("does not drop another window's session on close", async () => {
      mockStore.get.mockResolvedValue({
        windowSessions: {
          main: mainSession,
          "doc-1": {
            openTabs: [
              { path: "/mine.md", viewMode: "split", splitRatio: 0.5 },
            ],
            activeTab: 0,
            theme: "nord",
            zoom: 1,
          },
        },
      });
      unlabeledWindow();
      await loadSettings();

      await dropWindowSession();

      // Guessing "main" here would have deleted main's session.
      expect(mockStore.set).not.toHaveBeenCalled();
      expect(Object.keys(settingsState.windowSessions).sort()).toEqual([
        "doc-1",
        "main",
      ]);
    });
  });

  describe("saveSettings", () => {
    it("should save current settings to store", async () => {
      settingsState.viewMode = "editor";
      await saveSettings();
      vi.advanceTimersByTime(600);

      await vi.waitFor(() => {
        expect(mockStore.set).toHaveBeenCalledWith(
          "settings",
          expect.objectContaining({
            viewMode: "editor",
          }),
        );
        expect(mockStore.save).toHaveBeenCalled();
      });
    });

    it("should debounce multiple saves", async () => {
      updateViewMode("editor");
      updateTheme("monokai");
      updateSplitRatio(0.6);

      vi.advanceTimersByTime(600);

      await vi.waitFor(() => {
        expect(mockStore.set).toHaveBeenCalledTimes(1);
      });
    });
  });

  // The migration contract (.opencode/plans/multi-window.md): existing
  // settings — especially the theme — are promoted to the multi-window
  // shape exactly once, mirrors stay for downgrades, and only this window's
  // session slot is ever written.
  describe("window sessions (migration contract)", () => {
    const legacyBlob = {
      viewerTheme: "monokai",
      openTabs: [{ path: "/a.md", viewMode: "split", splitRatio: 0.5 }],
      activeTab: 0,
      zoomLevel: 1.25,
    };

    it("promotes the legacy flat fields into the main session", async () => {
      mockStore.get.mockResolvedValue({ ...legacyBlob });

      await loadSettings();

      expect(settingsState.windowSessions["main"]).toEqual({
        openTabs: legacyBlob.openTabs,
        activeTab: 0,
        theme: "monokai",
        zoom: 1.25,
      });
      // And the live values are the promoted session's.
      expect(settingsState.viewerTheme).toBe("monokai");
      expect(settingsState.zoomLevel).toBe(1.25);
      expect(settingsState.openTabs).toEqual(legacyBlob.openTabs);
    });

    it("applies a saved session over the legacy mirrors", async () => {
      mockStore.get.mockResolvedValue({
        ...legacyBlob,
        windowSessions: {
          main: {
            openTabs: [{ path: "/b.md", viewMode: "editor", splitRatio: 0.3 }],
            activeTab: 0,
            theme: "solarized",
            zoom: 2,
          },
        },
      });

      await loadSettings();

      // The session wins — the flat fields are only a mirror.
      expect(settingsState.viewerTheme).toBe("solarized");
      expect(settingsState.zoomLevel).toBe(2);
      expect(settingsState.openTabs).toEqual([
        { path: "/b.md", viewMode: "editor", splitRatio: 0.3 },
      ]);
    });

    it("is idempotent: promoting, saving and reloading changes nothing", async () => {
      mockStore.get.mockResolvedValue({ ...legacyBlob });
      await loadSettings();
      await flushSettings();
      const written = mockStore.set.mock.calls[0][1] as Record<string, unknown>;

      // Feed the written shape back in, as the next start sees it.
      mockStore.get.mockResolvedValue(written);
      await loadSettings();

      const sessions = written.windowSessions as Record<string, unknown>;
      expect(settingsState.windowSessions["main"]).toEqual(sessions.main);
      expect(settingsState.viewerTheme).toBe("monokai");
      expect(settingsState.openTabs).toEqual(legacyBlob.openTabs);
    });

    it("keeps the legacy mirrors in sync with the main session on save", async () => {
      mockStore.get.mockResolvedValue({ ...legacyBlob });
      await loadSettings();
      updateTheme("dracula");
      await flushSettings();

      const written = mockStore.set.mock.calls.at(-1)![1] as Record<
        string,
        unknown
      >;
      expect(written.viewerTheme).toBe("dracula");
      expect(written.openTabs).toEqual(legacyBlob.openTabs);
      expect(written.zoomLevel).toBe(1.25);
      expect(
        (written.windowSessions as Record<string, { theme: string }>).main
          .theme,
      ).toBe("dracula");
    });

    it("never lets a doc window overwrite main's legacy mirrors", async () => {
      mockWindow.label = "doc-1";
      mockStore.get.mockResolvedValue({
        ...legacyBlob,
        windowSessions: {
          main: { openTabs: [], activeTab: 0, theme: "monokai", zoom: 1.25 },
        },
      });
      await loadSettings();
      updateTheme("dracula");
      await flushSettings();

      const written = mockStore.set.mock.calls.at(-1)![1] as Record<
        string,
        unknown
      >;
      // main's mirror keeps main's theme...
      expect(written.viewerTheme).toBe("monokai");
      expect(
        (written.windowSessions as Record<string, { theme: string }>).main
          .theme,
      ).toBe("monokai");
      // ...while doc-1's own session carries the change.
      expect(
        (written.windowSessions as Record<string, { theme: string }>)["doc-1"]
          .theme,
      ).toBe("dracula");
    });

    it("keeps other windows' sessions from the disk blob on save", async () => {
      mockWindow.label = "doc-1";
      const onDisk = {
        main: { openTabs: [], activeTab: 0, theme: "monokai", zoom: 1 },
        "doc-2": { openTabs: [], activeTab: 0, theme: "nord", zoom: 1 },
      };
      mockStore.get.mockResolvedValue({ windowSessions: onDisk });
      await loadSettings();
      updateTheme("dracula");
      await flushSettings();

      const written = mockStore.set.mock.calls.at(-1)![1] as Record<
        string,
        unknown
      >;
      const sessions = written.windowSessions as Record<string, unknown>;
      // The other windows' slots are whatever the disk held, untouched.
      expect(sessions["doc-2"]).toEqual(onDisk["doc-2"]);
      expect(sessions.main).toEqual(onDisk.main);
    });

    it("starts a fresh doc window with empty tabs, not main's mirrors", async () => {
      mockWindow.label = "doc-1";
      mockStore.get.mockResolvedValue({ ...legacyBlob });

      await loadSettings();

      expect(settingsState.openTabs).toEqual([]);
      expect(settingsState.activeTab).toBe(0);
      // Theme and zoom are the defaults a new window starts from.
      expect(settingsState.viewerTheme).toBe("monokai");
      expect(settingsState.zoomLevel).toBe(1.25);
    });

    it("does not resurrect a dismissed main session from the legacy mirrors", async () => {
      // A modern blob without a main entry means main was dismissed — the
      // mirrors still holding its old tabs must NOT bring it back. The
      // bootstrap adopts the surviving doc window instead.
      mockStore.get.mockResolvedValue({
        viewerTheme: "monokai",
        openTabs: [
          { path: "/old-main.md", viewMode: "split", splitRatio: 0.5 },
        ],
        activeTab: 0,
        zoomLevel: 1.25,
        windowSessions: {
          "doc-1": {
            openTabs: [{ path: "/a.md", viewMode: "split", splitRatio: 0.5 }],
            activeTab: 0,
            theme: "nord",
            zoom: 1,
          },
        },
      });

      await loadSettings();

      expect(settingsState.openTabs).toEqual([
        { path: "/a.md", viewMode: "split", splitRatio: 0.5 },
      ]);
    });

    it("adopts the first non-empty session into the main slot", async () => {
      mockStore.get.mockResolvedValue({
        windowSessions: {
          main: { openTabs: [], activeTab: 0, theme: "github-dark", zoom: 1 },
          "doc-1": { openTabs: [], activeTab: 0, theme: "nord", zoom: 1 },
          "doc-2": {
            openTabs: [{ path: "/b.md", viewMode: "split", splitRatio: 0.5 }],
            activeTab: 0,
            theme: "monokai",
            zoom: 1,
          },
        },
      });

      await loadSettings();

      // doc-2 (the first non-empty candidate) becomes main; the empty main
      // slot is discarded; doc-1 (empty but real) still restores as a
      // window — no extra empty window appears.
      expect(settingsState.openTabs).toEqual([
        { path: "/b.md", viewMode: "split", splitRatio: 0.5 },
      ]);
      expect(Object.keys(settingsState.windowSessions).sort()).toEqual([
        "doc-1",
        "main",
      ]);
      expect(settingsState.windowSessions["doc-2"]).toBeUndefined();
    });

    it("adopts a session when main is missing entirely (crash case)", async () => {
      mockStore.get.mockResolvedValue({
        windowSessions: {
          "doc-2": {
            openTabs: [{ path: "/b.md", viewMode: "split", splitRatio: 0.5 }],
            activeTab: 0,
            theme: "monokai",
            zoom: 1,
          },
        },
      });

      await loadSettings();

      expect(settingsState.windowSessions["main"]).toBeDefined();
      expect(settingsState.windowSessions["doc-2"]).toBeUndefined();
      expect(settingsState.openTabs).toEqual([
        { path: "/b.md", viewMode: "split", splitRatio: 0.5 },
      ]);
    });

    it("starts fresh when main is missing and every session is empty", async () => {
      mockStore.get.mockResolvedValue({
        windowSessions: {
          "doc-1": { openTabs: [], activeTab: 0, theme: "nord", zoom: 1 },
          "doc-2": { openTabs: [], activeTab: 0, theme: "nord", zoom: 1 },
        },
      });

      await loadSettings();

      // Empty sessions carry no content (untitled text is never persisted),
      // so there is nothing to return to — a clean start beats empty ghosts.
      expect(settingsState.windowSessions).toEqual({});
      expect(settingsState.openTabs).toEqual([]);
    });

    it("restores the set faithfully when main has tabs", async () => {
      const mainTabs = [{ path: "/a.md", viewMode: "split", splitRatio: 0.5 }];
      mockStore.get.mockResolvedValue({
        windowSessions: {
          main: {
            openTabs: mainTabs,
            activeTab: 0,
            theme: "github-dark",
            zoom: 1,
          },
          "doc-1": {
            openTabs: [{ path: "/b.md", viewMode: "split", splitRatio: 0.5 }],
            activeTab: 0,
            theme: "nord",
            zoom: 1,
          },
        },
      });

      await loadSettings();

      expect(Object.keys(settingsState.windowSessions).sort()).toEqual([
        "doc-1",
        "main",
      ]);
      expect(settingsState.openTabs).toEqual(mainTabs);
    });

    it("clears the legacy mirrors when the main session is dismissed", async () => {
      mockStore.get.mockResolvedValue({
        ...legacyBlob, // mirrors still hold the old main session
        windowSessions: {
          main: {
            openTabs: legacyBlob.openTabs,
            activeTab: 0,
            theme: "monokai",
            zoom: 1.25,
          },
        },
      });
      await loadSettings();

      await dropWindowSession();

      const written = mockStore.set.mock.calls.at(-1)![1] as Record<
        string,
        unknown
      >;
      expect(written.openTabs).toEqual([]); // mirrors cleared, not stale
      expect(Object.keys(written.windowSessions as object)).toEqual([]);
    });

    it("drops the stale recent-files key when writing past it", async () => {
      // The recent-files pipeline is gone; a key left by an older version
      // must not survive the next write.
      mockStore.get.mockResolvedValue({ recentFiles: ["/z.md"] });
      await loadSettings();
      await flushSettings();

      const written = mockStore.set.mock.calls.at(-1)![1] as Record<
        string,
        unknown
      >;
      expect(written.recentFiles).toBeUndefined();
    });

    it("drops the window's session when the window closes for good", async () => {
      mockWindow.label = "doc-1";
      mockStore.get.mockResolvedValue({
        windowSessions: {
          main: { openTabs: [], activeTab: 0, theme: "monokai", zoom: 1 },
          "doc-1": { openTabs: [], activeTab: 0, theme: "nord", zoom: 1 },
        },
      });
      await loadSettings();

      await dropWindowSession();

      const written = mockStore.set.mock.calls.at(-1)![1] as Record<
        string,
        unknown
      >;
      expect(Object.keys(written.windowSessions as object)).toEqual(["main"]);
    });

    it("preserves unknown settings keys through the round trip", async () => {
      mockStore.get.mockResolvedValue({ futureFeature: 42 });

      await loadSettings();
      await flushSettings();

      const written = mockStore.set.mock.calls.at(-1)![1] as Record<
        string,
        unknown
      >;
      expect(written.futureFeature).toBe(42);
    });
  });
});
