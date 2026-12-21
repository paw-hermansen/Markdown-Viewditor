import { save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { fileState } from "$lib/stores/file.svelte";
import { defaultSavePath } from "$lib/utils/path";
import type { SaveFilter } from "./types";

/**
 * The save half of every exporter: the suggested path (the document name,
 * saved next to the source file) and the platform save dialog. Returns
 * `null` when the user cancels — the exporter then returns empty warnings.
 */
export async function promptExportSavePath(
  fileName: string,
  filter: SaveFilter,
): Promise<string | null> {
  return save({
    defaultPath: defaultSavePath({
      dirSource: fileState.currentFile,
      nameSource: fileName,
      extension: filter.extensions[0],
    }),
    filters: [filter],
  });
}

/**
 * Write the exported artifact. Bytes cross Tauri IPC as a JSON number array
 * today (~4× bloat on large documents) — this is the one place to swap for a
 * base64/raw channel.
 */
export async function writeExportFile(
  path: string,
  content: Uint8Array | string,
): Promise<void> {
  if (typeof content === "string") {
    await invoke("write_file", { path, content });
    return;
  }
  await invoke("write_file_binary", { path, content: Array.from(content) });
}
