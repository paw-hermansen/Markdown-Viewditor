import { invoke } from "@tauri-apps/api/core";
import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow, Window } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  findTabByPath,
  insertTransferTab,
  removeTab,
  snapshotTab,
  tabById,
  tabDirty,
  tabPath,
  tabsState,
  type DocTab,
  type TabTransfer,
} from "$lib/stores/tabs.svelte";
import { settingsState } from "$lib/stores/settings.svelte";
import { toast } from "$lib/stores/toast.svelte";
import type { ViewMode } from "$lib/types";

/**
 * Tab transfers between windows (Move/Copy to Window). A transfer carries
 * the live document — unsaved buffer included. The target acknowledges once
 * the tab is in; only then does a *move* drop the source tab, so a dirty
 * buffer is never lost to a dead window.
 */

/** A tab transfer event payload. */
export interface TransferPayload extends TabTransfer {
  /** Unique id, echoed back in the target's `transfer-ack`. */
  id: string;
  /** Sender's window label (where the ack goes). */
  from: string;
  /** Addressee's window label — nobody else may act on this transfer. */
  to: string;
}

/** Ack for a transfer: `accepted` false means the target kept its own
 *  copy of the document and the sender must keep its tab. */
interface TransferAck {
  id: string;
  accepted: boolean;
}

export interface TransferHost {
  /** This window's label. */
  label: string;
  /** The active view mode (snapshotted into the transfer). */
  viewMode(): ViewMode;
  /** Activate a tab here (a transferred tab becomes the active one). */
  activateTab(tab: DocTab): Promise<unknown>;
  /** Close a tab here after a successful move. */
  closeTab(id: number, opts: { skipUnsavedPrompt: boolean }): Promise<unknown>;
}

export function createTabTransfers(host: TransferHost) {
  /** "window-ready" resolvers for windows this window is creating. */
  const windowReadyWaiters = new Map<string, () => void>();

  /** Next free document-window label "doc-<n>": never one that is open or
   *  persisted in a session (so a relaunch restores it under the same name). */
  async function nextWindowLabel(): Promise<string> {
    const used = new Set(Object.keys(settingsState.windowSessions));
    for (const w of await Window.getAll().catch(() => [])) used.add(w.label);
    let n = 1;
    while (used.has(`doc-${n}`)) n++;
    return `doc-${n}`;
  }

  /**
   * Create the document window `label` (geometry from `window_geometry`
   * when the label has been seen before) and resolve once its frontend
   * reports ready to receive a transfer.
   */
  async function createDocWindow(label: string): Promise<void> {
    const geometry = await invoke<{
      x: number;
      y: number;
      width: number;
      height: number;
      maximized: boolean;
    } | null>("window_geometry", { label }).catch(() => null);

    const ready = new Promise<void>((resolve) => {
      windowReadyWaiters.set(label, () => {
        windowReadyWaiters.delete(label);
        resolve();
      });
      // A window whose frontend never comes up must not wedge the flow —
      // the transfer that follows reports its own failure.
      setTimeout(() => {
        if (windowReadyWaiters.delete(label)) resolve();
      }, 5000);
    });

    const win = new WebviewWindow(label, {
      url: "/",
      title: "Markdown Viewditor",
      ...(geometry
        ? {
            x: Math.round(geometry.x),
            y: Math.round(geometry.y),
            width: Math.round(geometry.width),
            height: Math.round(geometry.height),
          }
        : {}),
    });
    // Surface a failed creation early instead of waiting out the timeout.
    win.once("tauri://error", () => {
      // Let the flow continue; the transfer that follows reports its own
      // failure to the user.
      windowReadyWaiters.get(label)?.();
    });
    await ready;
    if (geometry?.maximized) {
      void WebviewWindow.getByLabel(label)
        .then((w) => w?.maximize().catch(() => {}))
        .catch(() => {});
    }
  }

  /** Deliver a transfer to window `dest` and wait for its ack. Resolves
   *  whether the target accepted the document (see {@link TransferAck}). */
  async function sendTransfer(
    dest: string,
    transfer: TransferPayload,
  ): Promise<boolean> {
    let unlisten: (() => void) | undefined;
    try {
      return await new Promise<boolean>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`window ${dest} did not respond`)),
          3000,
        );
        void listen<TransferAck>(
          "transfer-ack",
          (event) => {
            if (event.payload.id !== transfer.id) return;
            clearTimeout(timer);
            resolve(event.payload.accepted);
          },
          // Scoped to this window: acks for other senders' transfers must
          // not reach this waiter at all.
          { target: host.label },
        )
          .then((un) => {
            unlisten = un;
            void emitTo(dest, "transfer-tab", transfer).catch((e) => {
              clearTimeout(timer);
              reject(e);
            });
          })
          .catch((e) => {
            clearTimeout(timer);
            reject(e);
          });
      });
    } finally {
      unlisten?.();
    }
  }

  /**
   * Move or copy the tab to another window: `target` is a window label, or
   * null for a fresh "New Window". The tab is dropped on a move only after
   * the target acknowledged the transfer.
   */
  async function transferTabToWindow(
    tabId: number,
    target: string | null,
    move: boolean,
  ) {
    if (!tabById(tabId)) return;
    try {
      let dest = target;
      if (!dest) {
        dest = await nextWindowLabel();
        await createDocWindow(dest);
      }
      if (!tabById(tabId)) return; // closed while the window was opening
      // Snapshot at send time so the transfer carries the document as it
      // is now — creating a window can take a moment.
      const transfer: TransferPayload = {
        id: `${host.label}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        from: host.label,
        to: dest,
        ...snapshotTab(tabById(tabId), host.viewMode()),
      };
      const accepted = await sendTransfer(dest, transfer);
      if (!move) return;
      if (accepted) {
        await host.closeTab(tabId, { skipUnsavedPrompt: true });
      } else {
        toast.info(
          "Not moved",
          "That window already has this file open with unsaved changes — this tab stays here.",
        );
      }
    } catch (e) {
      toast.error(
        move ? "Failed to move the tab" : "Failed to copy the tab",
        String(e),
      );
    }
  }

  /**
   * A tab arrived from another window: show it here. Returns whether the
   * sender may drop its tab — the document is safe in this window.
   *
   * Per-window dedupe: a file already open here activates its existing
   * tab instead of stacking a duplicate. A transfer carrying unsaved
   * changes adopts them into that tab when it is clean and inactive; when
   * both sides hold unsaved changes (or the existing tab is live and
   * busy), the transfer is refused — work is never lost either way.
   */
  async function applyTransfer(transfer: TabTransfer): Promise<boolean> {
    const existing = transfer.path ? findTabByPath(transfer.path) : undefined;
    const transferDirty = transfer.content !== transfer.saved;
    if (existing) {
      const adopt =
        transferDirty &&
        !tabDirty(existing) &&
        existing.id !== tabsState.activeId;
      if (adopt) {
        existing.pending = false;
        existing.content = transfer.content;
        existing.saved = transfer.saved;
        existing.file = { ...transfer.file };
        existing.viewMode = transfer.viewMode;
        existing.splitRatio = transfer.splitRatio;
      }
      await host.activateTab(existing);
      focusThisWindow();
      return !transferDirty || adopt;
    }

    const first = tabsState.tabs[0];
    // A fresh window starts with one empty Untitled placeholder — the
    // transfer replaces it (same rule as the startup restore).
    const placeholder =
      tabsState.tabs.length === 1 && !tabPath(first) && !tabDirty(first);
    const tab = insertTransferTab(transfer);
    await host.activateTab(tab);
    if (placeholder && first.id !== tabsState.activeId) removeTab(first.id);
    focusThisWindow();
    return true;
  }

  /** Bring this window to the front (a courtesy after a transfer). */
  function focusThisWindow() {
    try {
      void getCurrentWindow().setFocus();
    } catch {
      // outside Tauri (tests, plain-browser dev)
    }
  }

  /**
   * The event surface: transfers addressed to this window, the handshake
   * for windows this window creates, and the ready notice to whoever
   * created this one (registered first, so no transfer can be lost in
   * between). Returns the unlisten function.
   */
  async function attach(): Promise<() => void> {
    const unlistenTransferTab = await listen<TransferPayload>(
      "transfer-tab",
      async (event) => {
        const transfer = event.payload;
        if (transfer.to !== host.label) return;
        const accepted = await applyTransfer(transfer);
        void emitTo(transfer.from, "transfer-ack", {
          id: transfer.id,
          accepted,
        }).catch(() => {});
      },
      { target: host.label },
    );
    const unlistenWindowReady = await listen<{ label: string }>(
      "window-ready",
      (event) => {
        windowReadyWaiters.get(event.payload.label)?.();
      },
    );
    void emit("window-ready", { label: host.label }).catch(() => {});
    return () => {
      unlistenTransferTab();
      unlistenWindowReady();
    };
  }

  return {
    nextWindowLabel,
    createDocWindow,
    sendTransfer,
    transferTabToWindow,
    applyTransfer,
    focusThisWindow,
    attach,
  };
}
