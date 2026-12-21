import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * This window's label: "main", or "doc-N" for a moved/copied tab window.
 * Outside Tauri (unit tests, plain-browser dev) every window behaves like
 * "main".
 */
export function currentWindowLabel(): string {
  try {
    return getCurrentWindow().label || "main";
  } catch {
    return "main";
  }
}
