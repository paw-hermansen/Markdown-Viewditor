import { invoke } from "@tauri-apps/api/core";
import { listen, emitTo } from "@tauri-apps/api/event";
import { Window } from "@tauri-apps/api/window";
import { MSG } from "$lib/constants/messages";
import { dropWindowSession, flushSettings } from "$lib/stores/settings.svelte";
import { toast } from "$lib/stores/toast.svelte";

/**
 * Quit All (Ctrl+Q) and window-close coordination. Unsaved changes are
 * gated one window at a time — the initiator walks the window set so at
 * most one dialog is open — and a cancel anywhere aborts the quit.
 */

/** Quit gate request, addressed to one window. */
export interface QuitRequest {
  id: string;
  from: string;
  to: string;
}

interface QuitResponse {
  id: string;
  ok: boolean;
}

export interface QuitHost {
  /** This window's label. */
  label: string;
  /** Unsaved-changes gate for every tab in this window. */
  confirmAllUnsaved(message: string): Promise<boolean>;
}

/**
 * True when any *document* window other than `label` is open. The transient
 * "print" window is not one — the same rule the Quit All walk below applies.
 * Counting it here would push the last real window down the
 * `dropWindowSession()` branch of `handleCloseWindow` and throw away a
 * session that was supposed to come back at the next launch.
 */
export async function otherWindowsExist(label: string): Promise<boolean> {
  try {
    const all = await Window.getAll();
    return all.some((w) => w.label !== label && w.label !== "print");
  } catch {
    return false;
  }
}

export function createQuitProtocol(host: QuitHost) {
  /** Ask one window to run its unsaved gate. False = the user cancelled. */
  function requestQuitGate(label: string, id: string): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      let unlisten: (() => void) | undefined;
      const timer = setTimeout(() => {
        unlisten?.();
        reject(new Error(`window ${label} did not respond`));
      }, 5000);
      void listen<QuitResponse>(
        "quit-response",
        (event) => {
          if (event.payload.id !== id) return;
          clearTimeout(timer);
          unlisten?.();
          resolve(event.payload.ok);
        },
        { target: host.label },
      )
        .then((un) => {
          unlisten = un;
          void emitTo(label, "quit-request", {
            id,
            from: host.label,
            to: label,
          }).catch((e) => {
            clearTimeout(timer);
            unlisten?.();
            reject(e);
          });
        })
        .catch((e) => {
          clearTimeout(timer);
          reject(e);
        });
    });
  }

  /**
   * Quit All (Ctrl+Q, palette "Quit All"): the whole window set is kept
   * and restored at the next start. Unsaved changes are gated one window
   * at a time; a cancel anywhere aborts the quit and nothing closes.
   */
  async function handleQuitAll(): Promise<void> {
    try {
      if (!(await host.confirmAllUnsaved(MSG.exitUnsaved))) return;
      await flushSettings();
      const others = (await Window.getAll().catch(() => []))
        .map((w) => w.label)
        .filter((label) => label !== host.label && label !== "print");
      for (const label of others) {
        const id = `${host.label}-quit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        if (!(await requestQuitGate(label, id))) return;
      }
      // Settle this window's own write LAST. The gate walk is interactive and
      // this window stays live and usable throughout it, so anything that
      // changed since the flush above would otherwise die with the webview.
      // Each other window flushes itself when it answers its own gate.
      await flushSettings();
      await invoke("quit_app");
    } catch (e) {
      toast.error("Quit failed", String(e));
    }
  }

  /** Close this window (titlebar ✕, palette "Close Window"). Returns true
   *  if the window closed. */
  async function handleCloseWindow(): Promise<boolean> {
    if (!(await host.confirmAllUnsaved(MSG.closeWindowUnsaved))) return false;
    // A window explicitly closed while others remain must not be resurrected
    // at the next launch; the last window keeps its session — the "tabs come
    // back next time" behavior.
    if (await otherWindowsExist(host.label)) {
      await dropWindowSession();
    } else {
      await flushSettings();
    }
    try {
      await invoke("save_window_state");
    } catch {
      // best-effort; ignore persistence failures at exit
    }
    await invoke("force_close_window");
    return true;
  }

  /**
   * Quit-gate coordination for windows *other* than this one quitting: when
   * the quitting window asks, run this window's unsaved gate and answer
   * ok/cancel. Returns the unlisten function.
   */
  async function attach(): Promise<() => void> {
    return await listen<QuitRequest>(
      "quit-request",
      async (event) => {
        const { id, from, to } = event.payload;
        if (to !== host.label) return;
        const ok = await host.confirmAllUnsaved(MSG.exitUnsaved);
        if (ok) await flushSettings();
        void emitTo(from, "quit-response", { id, ok }).catch(() => {});
      },
      { target: host.label },
    );
  }

  return { requestQuitGate, handleQuitAll, handleCloseWindow, attach };
}
