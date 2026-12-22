import { save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { fileState } from "$lib/stores/file.svelte";
import { defaultSavePath } from "$lib/utils/path";
import { bytesToBase64 } from "$lib/utils/base64";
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
 * Write the exported artifact. Bytes cross Tauri IPC as a **base64
 * string** (1.33× — the old JSON number-array shape was ~4× bloat on
 * large documents), mirroring `read_file_as_base64`; the Rust command
 * (`write_file_binary`) decodes them.
 */
export async function writeExportFile(
  path: string,
  content: Uint8Array | string,
): Promise<void> {
  if (typeof content === "string") {
    await invoke("write_file", { path, content });
    return;
  }
  await invoke("write_file_binary", { path, content: bytesToBase64(content) });
}
