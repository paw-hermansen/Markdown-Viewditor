import { appDataDir } from "@tauri-apps/api/path";
import { invoke } from "@tauri-apps/api/core";
import { type ThemeInfo, registerUserThemes } from "$lib/utils/themes";

interface FileInfo {
  path: string;
  name: string;
  is_dir: boolean;
  size: number;
}

const THEMES_DIR = "themes";

function themeIdFromFilename(filename: string): string {
  return filename.replace(/\.css$/i, "").replace(/[^a-z0-9-]/g, "-");
}

function themeLabelFromFilename(filename: string): string {
  return filename
    .replace(/\.css$/i, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function loadUserThemes(): Promise<ThemeInfo[]> {
  try {
    // All persisted state lives in the app data dir (same base dir as
    // tauri-plugin-store's settings.json/window-state.json), so user-created
    // theme CSS lives there too.
    const dataDir = await appDataDir();
    const themesPath = `${dataDir}/${THEMES_DIR}`;

    let entries: FileInfo[];
    try {
      entries = await invoke<FileInfo[]>("list_files", { dir: themesPath });
    } catch {
      console.log(
        `User themes directory not found at: ${themesPath}\n` +
          `Create this directory and add .css files to use custom themes.`,
      );
      return [];
    }

    const cssFiles = entries.filter(
      (e) => !e.is_dir && e.name.endsWith(".css"),
    );

    const themes: ThemeInfo[] = [];
    for (const file of cssFiles) {
      try {
        const css = await invoke<string>("read_file", { path: file.path });
        themes.push({
          id: themeIdFromFilename(file.name),
          label: themeLabelFromFilename(file.name),
          type: guessThemeType(css),
          builtin: false,
          css,
        });
      } catch (err) {
        console.warn(`Failed to load user theme "${file.name}":`, err);
      }
    }

    if (themes.length > 0) {
      registerUserThemes(themes);
      console.log(`Loaded ${themes.length} user theme(s) from: ${themesPath}`);
    }

    return themes;
  } catch (err) {
    console.warn("Failed to load user themes:", err);
    return [];
  }
}

/**
 * Expand the `#abc` shorthand to `#aabbcc` so `#fff` and `#ffffff` compare
 * equal. Longer hexes pass through.
 */
function normalizeHex(hex: string): string {
  if (hex.length !== 4) return hex;
  return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
}

/**
 * Guess the theme's light/dark type from its CSS content (comments included).
 *
 * Word keywords match as substrings, so `highlighting` or `white-space` score
 * as pale — say the type outright in the header comment to be certain. Hex
 * keywords match a whole color literal only: `#fff` scores `#fff` and
 * `#ffffff`, never the "#fff" inside `#fff5f7` or `#ffff00`.
 */
export function guessThemeType(css: string): "light" | "dark" {
  const lower = css.toLowerCase();
  const lightKeywords = ["light", "white", "#fff", "#fafafa", "#f5f5f5"];
  const darkKeywords = ["dark", "#1e1e2e", "#282c34", "#272822", "#0d1117"];

  const hexes = new Set(
    (lower.match(/#[0-9a-f]{3,8}\b/g) ?? []).map(normalizeHex),
  );
  const score = (keywords: string[]): number =>
    keywords.filter((kw) =>
      kw.startsWith("#") ? hexes.has(normalizeHex(kw)) : lower.includes(kw),
    ).length;

  // A tie resolves to dark.
  return score(darkKeywords) >= score(lightKeywords) ? "dark" : "light";
}
