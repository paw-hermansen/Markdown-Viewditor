import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * This window's label: "main", or "doc-N" for a moved/copied tab window.
 *
 * Returns `null` when the label cannot be read — outside Tauri (unit tests,
 * plain-browser dev), or a webview whose metadata is missing. Callers that
 * need *some* label pick their own fallback (`?? "main"`); callers that must
 * not guess, like the settings store claiming a session slot, act on `null`
 * instead of landing in another window's.
 */
export function currentWindowLabel(): string | null {
  try {
    return getCurrentWindow().label || null;
  } catch {
    return null;
  }
}
