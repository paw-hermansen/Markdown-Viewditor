/**
 * Viewer “Download as PNG” save orchestration: sample the current theme
 * colours from the live DOM, open the native Save dialog, render the PNG
 * (lazily loading the raster/diagram pipeline) and write it through the
 * shared binary IPC path.
 */
import { save } from "@tauri-apps/plugin-dialog";
import { fileState } from "$lib/stores/file.svelte";
import { defaultSavePath, fileStem } from "$lib/utils/path";
import { visualFileKind, type VisualSource } from "$lib/utils/visual-source";
import { writeExportFile } from "./save";
import type { SaveFilter } from "./types";
import type { VisualPngOptions } from "./visual-png";

export const VISUAL_PNG_FILTER: SaveFilter = {
  name: "PNG image",
  extensions: ["png"],
};

export interface VisualThemeColors {
  inkColor: string;
  backgroundColor: string;
}

export interface VisualSaveOptions {
  resolution: 1 | 2 | 3 | 4;
  transparent: boolean;
}

export interface VisualSaveResult {
  savedPath: string;
}

function hasVisibleBackground(color: string): boolean {
  const value = color.trim().toLowerCase();
  if (!value || value === "transparent") return false;
  const m = /^rgba?\(([^)]+)\)$/.exec(value);
  if (!m) return true;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 4) return true;
  const alpha = Number.parseFloat(parts[3]);
  return Number.isFinite(alpha) ? alpha > 0 : true;
}

/**
 * Sample the PNG colours from the live Viewer DOM: the block's computed text
 * colour (math ink) and the viewer page background (the rendered content
 * root's computed background, falling back to the container the Viewer
 * paints with `--viewer-bg`, then `--viewer-bg` itself).
 */
export function sampleVisualTheme(
  block: Element,
  backgroundFallback?: Element | null,
): VisualThemeColors {
  const doc = block.ownerDocument;
  const view =
    doc?.defaultView ?? (typeof window !== "undefined" ? window : null);
  const contentRoot = doc?.getElementById("viewer-content") ?? null;
  const inkColor =
    (view ? view.getComputedStyle(block).color : "") ||
    (contentRoot && view ? view.getComputedStyle(contentRoot).color : "") ||
    "#000000";

  let backgroundColor = "";
  for (const el of [contentRoot, backgroundFallback]) {
    if (!el || !view) continue;
    const candidate = view.getComputedStyle(el).backgroundColor;
    if (hasVisibleBackground(candidate)) {
      backgroundColor = candidate;
      break;
    }
  }
  if (!backgroundColor && view) {
    const root = contentRoot ?? block;
    const variable = view
      .getComputedStyle(root)
      .getPropertyValue("--viewer-bg");
    if (hasVisibleBackground(variable)) backgroundColor = variable.trim();
  }
  if (!backgroundColor) backgroundColor = "#ffffff";
  return { inkColor, backgroundColor };
}

/** Suggested default file stem: `<document-stem>-<visual-kind>`. */
export function suggestedVisualPngName(
  visual: VisualSource,
  documentPath: string | null,
): string {
  const stem = fileStem(documentPath) ?? "Untitled";
  return `${stem}-${visualFileKind(visual.kind)}`;
}

/**
 * Open the Save dialog and write the PNG. Returns `null` when the user
 * cancels the Save dialog; render/write failures throw for the caller’s
 * error toast.
 */
export async function saveVisualPngFile(
  visual: VisualSource,
  options: VisualSaveOptions,
  colors: VisualThemeColors,
): Promise<VisualSaveResult | null> {
  const sourceFile = fileState.currentFile;
  const savePath = await save({
    defaultPath: defaultSavePath({
      dirSource: sourceFile,
      nameSource: suggestedVisualPngName(visual, sourceFile),
      extension: "png",
    }),
    filters: [VISUAL_PNG_FILTER],
  });
  if (!savePath) return null;

  const { renderVisualPng } = await import("./visual-png");
  const pngOptions: VisualPngOptions = {
    resolution: options.resolution,
    transparent: options.transparent,
    inkColor: colors.inkColor,
    backgroundColor: colors.backgroundColor,
  };
  const png = await renderVisualPng(visual, pngOptions);
  await writeExportFile(savePath, png);
  return { savedPath: savePath };
}
