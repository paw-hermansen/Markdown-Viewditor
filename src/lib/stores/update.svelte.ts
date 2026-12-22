import { invoke } from "@tauri-apps/api/core";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export const updateStatus = $state({
  available: false,
  version: "" as string,
  pendingUpdate: null as Awaited<ReturnType<typeof check>> | null,
});

export const updaterState = $state({
  enabled: true,
});

/**
 * Update UI state machine (About dialog, and anything else that offers the
 * update flow): one phase at a time with its message and download progress,
 * driven by {@link showAvailableUpdate}, {@link runUpdateCheck} and
 * {@link downloadAndInstall}.
 */
export type UpdatePhase =
  "idle" | "checking" | "downloading" | "installing" | "up-to-date" | "error";

export const updateUi = $state({
  phase: "idle" as UpdatePhase,
  message: "",
  pct: 0,
});

/** True while a check/download/install owns the flow (controls are disabled). */
export function isUpdateBusy(): boolean {
  return (
    updateUi.phase === "checking" ||
    updateUi.phase === "downloading" ||
    updateUi.phase === "installing"
  );
}

export async function initUpdaterEnabled(): Promise<void> {
  try {
    updaterState.enabled = await invoke<boolean>("is_updater_enabled");
  } catch {
    updaterState.enabled = false;
  }
}

export async function checkForUpdates(): Promise<boolean> {
  try {
    const update = await check();
    updateStatus.pendingUpdate = update;
    if (update?.available) {
      updateStatus.available = true;
      updateStatus.version = update.version;
      return true;
    }
    updateStatus.available = false;
    updateStatus.version = "";
    return false;
  } catch {
    return false;
  }
}

/**
 * Surface the pending update when the update UI opens. Without an available
 * update the machine is left alone (its last message stands, as the dialog's
 * own state used to).
 */
export function showAvailableUpdate(): void {
  if (updateStatus.available) {
    updateUi.phase = "idle";
    updateUi.message = `Version ${updateStatus.version} is available`;
  }
}

/** The "Check for Updates" action: checking → available | up-to-date. */
export async function runUpdateCheck(): Promise<boolean> {
  if (isUpdateBusy()) return false;
  updateUi.phase = "checking";
  updateUi.message = "";
  updateUi.pct = 0;
  const found = await checkForUpdates();
  if (found) {
    updateUi.phase = "idle";
    updateUi.message = `Version ${updateStatus.version} is available`;
  } else {
    updateUi.phase = "up-to-date";
    updateUi.message = "You are on the latest version";
  }
  return found;
}

/** The "Download & Install" action: downloading → installing → relaunch. */
export async function downloadAndInstall(): Promise<void> {
  const pending = updateStatus.pendingUpdate;
  if (!pending) return;
  try {
    updateUi.phase = "downloading";
    updateUi.message = "Downloading...";
    updateUi.pct = 0;
    let total = 0;
    let downloaded = 0;
    await pending.downloadAndInstall((event) => {
      if (event.event === "Started" && event.data.contentLength) {
        total = event.data.contentLength;
      } else if (event.event === "Progress") {
        downloaded += event.data.chunkLength ?? 0;
        if (total > 0) {
          updateUi.pct = Math.min(100, Math.round((downloaded / total) * 100));
          updateUi.message = `Downloading... ${updateUi.pct}%`;
        }
      }
    });
    updateUi.phase = "installing";
    updateUi.message = "Installing...";
    await relaunch();
  } catch (err) {
    updateUi.phase = "error";
    updateUi.message = err instanceof Error ? err.message : String(err);
  }
}
