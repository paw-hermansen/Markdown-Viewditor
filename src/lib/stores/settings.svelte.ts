import { Store } from "@tauri-apps/plugin-store";
import { currentWindowLabel } from "$lib/utils/window-label";
import { setPrettyMode } from "$lib/highlight/pretty/mode";
import type {
  Settings,
  SessionSnapshot,
  ViewMode,
  WindowSession,
} from "$lib/types";
import { onDetectorsChanged, presetFor } from "$lib/utils/markdown-levels";

const STORE_FILE = "settings.json";

const DEFAULT_SETTINGS: Settings = {
  viewMode: "split",
  editorFontSize: 14,
  editorFontFamily:
    "'JetBrains Mono', 'Fira Code', ui-monospace, 'SF Mono', 'Cascadia Mono', 'Segoe UI Mono', Menlo, Consolas, 'Liberation Mono', monospace",
  editorLineNumbers: true,
  editorWordWrap: false,
  viewerTheme: "github-dark",
  prettySymbols: "off",
  splitRatio: 0.5,
  lastOpenedFile: null,
  windowSessions: {},
  openTabs: [],
  activeTab: 0,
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
  pdfOutputStyle: "neutral-dark",
  pdfHeaderFooter: "pages",
  odtIncludeFrontmatter: true,
  odtDiagramThemes: true,
  docxRasterizeMath: false,
  docxRasterizeSvg: true,
  docxRasterResolution: 2,
  docxIncludeFrontmatter: true,
  docxDiagramThemes: true,
  zoomLevel: 1,
};

export const settingsState = $state<Settings>({ ...DEFAULT_SETTINGS });

let store: Store | null = null;
let saveTimeout: ReturnType<typeof setTimeout> | null = null;

/**
 * This window's slot in `settings.windowSessions`. `null` when the label
 * cannot be read (see utils/window-label.ts): such a window keeps its global
 * settings but claims no slot at all, so it can never land in `main`'s and
 * destroy it. Seeded here rather than only in `applyWindowSession`, so a
 * write that beats `loadSettings` is already right; `applyWindowSession`
 * re-derives it.
 */
let windowLabel: string | null = currentWindowLabel();
/** Set when this window's session was dropped (closed while others live). */
let sessionDropped = false;

/**
 * What this launch restores. Taken in {@link applyWindowSession} — at load
 * time, before the page exists — because `settingsState.openTabs` is a
 * different thing and does not stay readable for long.
 *
 * `settingsState.openTabs` is the WRITE side: "the tabs to persist next",
 * rewritten by the tab-persist effect in `+page.svelte` on its first flush.
 * The restore path used to read that field, and the effect's first write —
 * the still-empty placeholder tab — landed first, so every launch lost its
 * saved session and collapsed to the `lastOpenedFile` fallback. One field
 * was serving both roles; this is the read side, owned by the loader.
 */
let sessionSnapshot: SessionSnapshot = { openTabs: [], activeTab: 0 };

/** The tabs this window restores at startup (see above). */
export function getSessionSnapshot(): SessionSnapshot {
  return sessionSnapshot;
}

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
 * Startup rule (see `.opencode/plans/multi-window.md`): the session is a
 * SET of windows — "main" is only Tauri's bootstrap label. When there is
 * no non-empty `main` session but another session holds tabs, that window
 * ADOPTS the main slot instead of the bootstrap opening an empty window
 * next to the restored ones. When `main` is missing and every session is
 * empty, the set is dropped for a fresh start (empty sessions carry no
 * content — untitled text is never persisted). Otherwise the set restores
 * faithfully.
 */
function adoptBootstrapSession(sessions: Record<string, WindowSession>): void {
  const main = sessions["main"];
  const others = Object.keys(sessions)
    .filter((label) => label !== "main")
    .sort();
  const nonEmpty = others.find((label) => sessions[label].openTabs.length > 0);
  if (nonEmpty && (!main || main.openTabs.length === 0)) {
    sessions["main"] = sessions[nonEmpty];
    delete sessions[nonEmpty];
  } else if (!main && !nonEmpty && others.length > 0) {
    for (const label of others) delete sessions[label];
  }
}

/**
 * Apply this window's persisted session (migration contract, see
 * `.opencode/plans/multi-window.md`). Sessions live in
 * `settings.windowSessions[<label>]`.
 *
 * Legacy (pre-multi-window) blobs have no `windowSessions` at all: their
 * flat `viewerTheme`/`openTabs`/`activeTab`/`zoomLevel` fields ARE the
 * main session and are promoted exactly once. A modern blob with a
 * missing entry means that session was dismissed — it must NOT resurrect
 * from the legacy mirrors. A window without a session (fresh "doc-N")
 * keeps the defaults for theme/zoom and starts with empty tabs.
 */
function applyWindowSession(saved: Partial<Settings> | undefined): void {
  windowLabel = currentWindowLabel();
  sessionDropped = false;
  // `store.get` hands back null for an empty store (first run), and that is
  // "no settings" — not a pre-multi-window blob. Reading `saved.windowSessions`
  // on null threw and aborted the load before any session was applied.
  const legacy = !!saved && saved.windowSessions === undefined;
  const sessions = { ...(saved?.windowSessions ?? {}) };

  if (legacy && windowLabel === "main") {
    sessions["main"] = {
      openTabs: saved?.openTabs ?? settingsState.openTabs,
      activeTab: saved?.activeTab ?? settingsState.activeTab,
      theme: saved?.viewerTheme ?? settingsState.viewerTheme,
      zoom: saved?.zoomLevel ?? settingsState.zoomLevel,
    };
  }
  if (windowLabel === "main") {
    adoptBootstrapSession(sessions);
  }

  settingsState.windowSessions = sessions;
  // A window that cannot name itself has no slot to read either: it starts
  // fresh, exactly like a new "doc-N" window.
  const session = windowLabel ? sessions[windowLabel] : undefined;
  if (session) {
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

  // Snapshot the restore copy while it is still the loaded session. The
  // live mirror above is about to be rewritten by the tab-persist effect;
  // `restoreSession` reads this instead (see `getSessionSnapshot`).
  sessionSnapshot = {
    openTabs: settingsState.openTabs.map((tab) => ({ ...tab })),
    activeTab: settingsState.activeTab,
  };
}

export async function loadSettings(): Promise<void> {
  try {
    store = await Store.load(STORE_FILE);
    const saved = await store.get<Partial<Settings>>("settings");
    if (saved) {
      Object.assign(settingsState, { ...DEFAULT_SETTINGS, ...saved });
    }
    applyWindowSession(saved);
    // Keep the non-reactive pretty-symbols mirror (used by the export
    // pipelines, which cannot load this runes store) in step.
    setPrettyMode(settingsState.prettySymbols);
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
 * was dropped), and the legacy flat mirrors follow the `main` session so
 * pre-multi-window versions keep reading their own shape. Everything else
 * is last-writer-wins.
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
    // No label means no slot: leave `windowSessions` exactly as it is on
    // disk, because writing under a guess would land in another window's
    // session. The global keys below still persist.
    if (windowLabel !== null) {
      if (sessionDropped) {
        delete sessions[windowLabel];
      } else {
        sessions[windowLabel] = session;
      }
    }
    const next: Record<string, unknown> = {
      ...current,
      ...state,
      windowSessions: sessions,
    };
    // The recent-files pipeline is gone (nothing read it); drop a stale
    // persisted key as we write past it.
    delete next.recentFiles;
    if (windowLabel === "main") {
      if (sessionDropped) {
        // A dismissed main session has no mirrors: an old version sees an
        // empty main, and nothing can read the old tabs back.
        next.openTabs = [];
        next.activeTab = 0;
      } else {
        // Legacy flat mirrors = the main session (downgrade safety).
        next.viewerTheme = session.theme;
        next.openTabs = session.openTabs;
        next.activeTab = session.activeTab;
        next.zoomLevel = session.zoom;
      }
    } else {
      // Never overwrite main's mirrors with this window's values — including
      // when this window has no label to claim its own slot with.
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
  // A window that never named itself has nothing to drop — and guessing
  // "main" here would delete main's session.
  if (windowLabel === null) return;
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
  if (key === "prettySymbols")
    setPrettyMode(value as Settings["prettySymbols"]);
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
