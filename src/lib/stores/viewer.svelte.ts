import type { ViewerState } from "$lib/types";
import { settingsState, updateTheme } from "$lib/stores/settings.svelte";
import { getThemeById } from "$lib/utils/themes";

export const viewerState = $state<ViewerState>({
  theme: settingsState.viewerTheme || "github-dark",
});

export function getThemeType(): "light" | "dark" {
  return getThemeById(viewerState.theme)?.type ?? "dark";
}

export function setTheme(theme: string) {
  viewerState.theme = theme;
  updateTheme(theme);
  applyThemeType(getThemeType());
}

function applyThemeType(type: "light" | "dark") {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", type);
    document.documentElement.setAttribute("data-theme-id", viewerState.theme);
    // Mirror for the pre-paint script in app.html — next startup skips the
    // wrong-skin flash while the settings store loads.
    try {
      localStorage.setItem("mv-theme-type", type);
    } catch {
      /* storage unavailable */
    }
  }
}

applyThemeType(getThemeType());
