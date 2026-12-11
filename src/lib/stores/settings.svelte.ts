import { Store } from "@tauri-apps/plugin-store";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Settings, ViewMode, WindowSession } from "$lib/types";
import { onDetectorsChanged, presetFor } from "$lib/utils/markdown-levels";

const STORE_FILE = "settings.json";

const DEFAULT_SETTINGS: Settings = {
  viewMode: "split",
  editorFontSize: 14,
  editorFontFamily: "'JetBrains Mono', 'Fira Code', monospace",
  editorLineNumbers: true,
  editorWordWrap: false,
  viewerTheme: "github-dark",
  splitRatio: 0.5,
  lastOpenedFile: null,
  windowSessions: {},
  openTabs: [],
  activeTab: 0,
  recentFiles: [],
  markdownLevel: "advanced",
  // Best-effort snapshot: the detector registry is incomplete at module load
  // (extension detectors register lazily), so syncPresetFeatures() re-derives
  // this preset set as the registry grows and on load.
  enabledFeatures: presetFor("advanced"),
  exportConfirmDismissed: false,
  odtRasterizeMath: false,
  odtRasterizeSvg: false,
  odtRasterResolution: 2,
  autoCheckUpdates: false,
  htmlIncludeFrontmatter: true,
  htmlBundleIncludeFrontmatter: true,
  pdfIncludeFrontmatter: true,
  odtIncludeFrontmatter: true,
  docxRasterizeMath: false,
  docxRasterizeSvg: true,
  docxRasterResolution: 2,
  docxIncludeFrontmatter: true,
  zoomLevel: 1,
};

export const settingsState = $state<Settings>({ ...DEFAULT_SETTINGS });

let store: Store | null = null;
let saveTimeout: ReturnType<typeof setTimeout> | null = null;

/** This window's label: "main", or "doc-N" for a moved/copied tab window. */
function currentWindowLabel(): string {
  try {
    return getCurrentWindow().label || "main";
  } catch {
    // Outside Tauri (unit tests, plain-browser dev): behave like "main".
    return "main";
  }
}

let windowLabel = "main";
/** Set when this window's session was dropped (closed while others live). */
let sessionDropped = false;

/**
 * Named presets derive their `enabledFeatures` from the detector registry
 * (patterns.md / PLAN-SYNTAX-LEVELS), but the registry is not complete when
 * this module first evaluates: extension detectors register lazily, when
 * their extension module loads. Saved sets can also predate newly added
 * toggles. Re-derive the set for preset levels whenever it drifts; custom
 * sets are user-authored and left untouched.
 */
function syncPresetFeatures(): void {
  const level = settingsState.markdownLevel;
  if (level === "custom") return;
  const preset = presetFor(level);
  const current = settingsState.enabledFeatures;
  if (
    preset.length === current.length &&
    preset.every((id) => current.includes(id))
  ) {
    return;
  }
  settingsState.enabledFeatures = preset;
  saveSettings();
}

onDetectorsChanged(syncPresetFeatures);

/**
 * Apply this window's persisted session (migration contract, see
 * `.opencode/plans/multi-window.md`). Sessions live in
 * `settings.windowSessions[<label>]`; a pre-multi-window blob has none and
 * its flat `viewerTheme`/`openTabs`/`activeTab`/`zoomLevel` fields are
 * promoted to the `main` session exactly once — after that first load the
 * two shapes are indistinguishable and the promotion is a no-op. A window
 * without a session (fresh "doc-N") keeps the defaults.
 */
function applyWindowSession(saved: Partial<Settings> | undefined): void {
  windowLabel = currentWindowLabel();
  sessionDropped = false;
  const sessions = saved?.windowSessions ?? settingsState.windowSessions;
  let session = sessions[windowLabel];
  if (!session && windowLabel === "main") {
    session = {
      openTabs: saved?.openTabs ?? settingsState.openTabs,
      activeTab: saved?.activeTab ?? settingsState.activeTab,
      theme: saved?.viewerTheme ?? settingsState.viewerTheme,
      zoom: saved?.zoomLevel ?? settingsState.zoomLevel,
    };
  }
  settingsState.windowSessions = { ...sessions };
  if (session) {
    settingsState.windowSessions[windowLabel] = session;
    settingsState.viewerTheme = session.theme;
    settingsState.openTabs = session.openTabs;
    settingsState.activeTab = session.activeTab;
    settingsState.zoomLevel = session.zoom;
  } else {
    // Fresh window (no session yet): start with an empty tab set — the
    // legacy flat mirrors hold *main's* tabs and must not be duplicated
    // here. Theme and zoom intentionally keep the flat values: they are
    // the defaults a new window starts from.
    settingsState.openTabs = [];
    settingsState.activeTab = 0;
  }
}

export async function loadSettings(): Promise<void> {
  try {
    store = await Store.load(STORE_FILE);
    const saved = await store.get<Partial<Settings>>("settings");
    if (saved) {
      Object.assign(settingsState, { ...DEFAULT_SETTINGS, ...saved });
    }
    applyWindowSession(saved);
    // Heal a stale saved (or default) preset set now that saved settings
    // have been applied — late detector registrations heal it via
    // onDetectorsChanged above.
    syncPresetFeatures();
  } catch (error) {
    console.error("Failed to load settings:", error);
  }
}

/**
 * Merge-on-write (migration contract rule 4): another window may have
 * written its own session — or a global key — since this window read the
 * blob. Only this window's session slot is replaced (or removed, when it
 * was dropped), `recentFiles` merges as a union so concurrent additions in
 * two windows both survive, and the legacy flat mirrors follow the `main`
 * session so pre-multi-window versions keep reading their own shape.
 * Everything else is last-writer-wins.
 */
async function writeSettings(): Promise<void> {
  if (!store) return;
  try {
    const current =
      (await store.get<Record<string, unknown>>("settings")) ?? {};
    const state: Record<string, unknown> = { ...settingsState };
    const session: WindowSession = {
      openTabs: settingsState.openTabs,
      activeTab: settingsState.activeTab,
      theme: settingsState.viewerTheme,
      zoom: settingsState.zoomLevel,
    };
    const sessions = {
      ...((current.windowSessions as Record<string, WindowSession>) ?? {}),
    };
    if (sessionDropped) {
      delete sessions[windowLabel];
    } else {
      sessions[windowLabel] = session;
    }
    const recent = (current.recentFiles as string[] | undefined) ?? [];
    const next: Record<string, unknown> = {
      ...current,
      ...state,
      windowSessions: sessions,
      recentFiles: [...new Set([...settingsState.recentFiles, ...recent])],
    };
    if (windowLabel === "main") {
      // Legacy flat mirrors = the main session (downgrade safety).
      next.viewerTheme = session.theme;
      next.openTabs = session.openTabs;
      next.activeTab = session.activeTab;
      next.zoomLevel = session.zoom;
    } else {
      // Never overwrite main's mirrors with this window's values.
      next.viewerTheme =
        (current.viewerTheme as string | undefined) ?? session.theme;
      next.openTabs = (current.openTabs as unknown[] | undefined) ?? [];
      next.activeTab = (current.activeTab as number | undefined) ?? 0;
      next.zoomLevel =
        (current.zoomLevel as number | undefined) ?? session.zoom;
    }
    await store.set("settings", next);
    await store.save();
  } catch (error) {
    console.error("Failed to save settings:", error);
  }
}

export async function saveSettings(): Promise<void> {
  if (!store) return;

  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }

  saveTimeout = setTimeout(() => {
    void writeSettings();
  }, 500);
}

/**
 * Write any pending settings immediately. The debounced write dies with the
 * webview, so the window-close and exit paths must settle it themselves.
 */
export async function flushSettings(): Promise<void> {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
    saveTimeout = null;
  }
  await writeSettings();
}

/**
 * Drop this window's session from the persisted blob (window closed while
 * other windows remain — it must not be resurrected at the next launch)
 * and write through immediately.
 */
export async function dropWindowSession(): Promise<void> {
  sessionDropped = true;
  const sessions = { ...settingsState.windowSessions };
  delete sessions[windowLabel];
  settingsState.windowSessions = sessions;
  await flushSettings();
}

export function updateSetting<K extends keyof Settings>(
  key: K,
  value: Settings[K],
): void {
  (settingsState as Settings)[key] = value;
  saveSettings();
}

export function updateViewMode(mode: ViewMode): void {
  settingsState.viewMode = mode;
  saveSettings();
}

export function updateTheme(theme: string): void {
  settingsState.viewerTheme = theme;
  saveSettings();
}

export function updateRecentFiles(files: string[]): void {
  settingsState.recentFiles = [...files];
  saveSettings();
}

export function updateLastOpenedFile(path: string | null): void {
  settingsState.lastOpenedFile = path;
  saveSettings();
}

export function updateSplitRatio(ratio: number): void {
  settingsState.splitRatio = Math.max(0.2, Math.min(0.8, ratio));
  saveSettings();
}

/**
 * Label for the `exportConfirmDismissed` setting. Shared by the Export as…
 * menu checkbox and the export confirmation dialog hint so the two can never
 * drift apart — the hint quotes this label verbatim.
 */
export function exportConfirmSettingLabel(exportOnly: boolean): string {
  return exportOnly
    ? "Show export confirmation"
    : "Show export and print confirmation";
}
