/**
 * Viewer-only DOM controller for block-visual “Download as PNG” controls.
 *
 * The renderer marks each successful block visual with
 * `data-visual-id="<id>"` and returns the source/options metadata alongside
 * the HTML. This module wraps each marked block in a shell, appends a real
 * button outside the visual subtree (so horizontal scrolling never moves or
 * clips it), and owns the same hover/focus/touch reveal behaviour as the
 * code-block Copy control. The actual dialog and PNG work are delegated to
 * the Viewer so this controller stays DOM-only and testable.
 *
 * The DOM is rebuilt wholesale for every Viewer render; `destroy()` clears
 * listeners, timers and tooltip state and restores each block before the
 * next render attaches fresh controls.
 */
import type { VisualSource } from "$lib/utils/visual-source";
import { visualKindLabel } from "$lib/utils/visual-source";
import { tooltip } from "$lib/utils/tooltip";
import { hideTooltip } from "$lib/stores/tooltip.svelte";
import { iconSvgMarkup } from "./icon-markup";

export type VisualButtonState = "idle" | "pending";

export interface VisualActionRequest {
  visual: VisualSource;
  /** The marked visual element (inside the shell). */
  block: HTMLElement;
  button: HTMLButtonElement;
}

export interface VisualActionsOptions {
  root: HTMLElement;
  visuals: VisualSource[];
  onDownloadRequest: (request: VisualActionRequest) => void;
}

export interface VisualActionsController {
  destroy(): void;
  setButtonState(id: number, state: VisualButtonState): void;
  /** Mark which block's download dialog is open (null closes all). */
  setDialogOpen(id: number | null): void;
}

type PointerGesture = {
  pointerId: number;
  pointerType: string;
  x: number;
  y: number;
  startedAt: number;
  moved: boolean;
  block: HTMLElement | null;
};

interface BlockControl {
  visual: VisualSource;
  block: HTMLElement;
  shell: HTMLElement;
  button: HTMLButtonElement;
  tooltipDestroy: () => void;
  pending: boolean;
}

const TAP_MAX_MS = 600;
const TAP_MAX_DISTANCE_PX = 10;

function attachTooltip(el: HTMLElement): () => void {
  const result = tooltip(el);
  return () => {
    if (result && typeof result === "object" && "destroy" in result) {
      const destroy = result.destroy;
      if (typeof destroy === "function") destroy();
    }
  };
}

function blockShellFromTarget(
  root: HTMLElement,
  target: EventTarget | null,
): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const shell = target.closest<HTMLElement>(".visual-download-block");
  return shell && root.contains(shell) ? shell : null;
}

export function attachVisualActions(
  options: VisualActionsOptions,
): VisualActionsController {
  const { root, visuals, onDownloadRequest } = options;
  const controls = new Map<number, BlockControl>();
  let destroyed = false;

  for (const visual of visuals) {
    if (!Number.isInteger(visual.id) || visual.id < 0) continue;
    const block = root.querySelector<HTMLElement>(
      `[data-visual-id="${visual.id}"]`,
    );
    if (!block || block.closest(".visual-download-block")) continue;

    const shell = document.createElement("div");
    shell.className = "visual-download-block";
    shell.dataset.visualDownloadBlock = String(visual.id);
    shell.dataset.visualKind = visual.kind;
    const align = block.getAttribute("data-align");
    if (align) shell.dataset.visualAlign = align;
    const mermaidMaxWidth = block.style
      .getPropertyValue("--mermaid-max-width")
      .trim();
    if (mermaidMaxWidth) {
      shell.style.setProperty("--visual-mermaid-max-width", mermaidMaxWidth);
    }

    block.replaceWith(shell);
    shell.appendChild(block);

    const labelText = `Download ${visualKindLabel(visual.kind)} as PNG`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "visual-download-btn";
    button.dataset.visualDownloadFor = String(visual.id);
    button.setAttribute("aria-label", labelText);
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.title = labelText;

    const iconHost = document.createElement("span");
    iconHost.className = "visual-download-icon";
    iconHost.setAttribute("aria-hidden", "true");
    iconHost.innerHTML = iconSvgMarkup("download");
    button.appendChild(iconHost);

    const control: BlockControl = {
      visual,
      block,
      shell,
      button,
      tooltipDestroy: attachTooltip(button),
      pending: false,
    };
    controls.set(visual.id, control);

    button.addEventListener("click", () => {
      if (destroyed || control.pending) return;
      hideTooltip();
      onDownloadRequest({ visual, block, button });
    });
    shell.appendChild(button);
  }

  if (controls.size === 0) {
    return {
      destroy() {
        destroyed = true;
      },
      setButtonState() {},
      setDialogOpen() {},
    };
  }

  let revealed: HTMLElement | null = null;
  const setRevealed = (shell: HTMLElement | null) => {
    if (shell === revealed) return;
    revealed?.classList.remove("is-revealed");
    revealed = shell;
    revealed?.classList.add("is-revealed");
  };

  let gesture: PointerGesture | null = null;

  const onPointerDown = (e: PointerEvent) => {
    if (destroyed) return;
    const insideRoot = e.target instanceof Node && root.contains(e.target);
    if (!revealed && !insideRoot) return;
    if (e.pointerType === "mouse") {
      const shell = blockShellFromTarget(root, e.target);
      if (revealed && shell !== revealed) setRevealed(null);
      gesture = null;
      return;
    }
    gesture = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      x: e.clientX,
      y: e.clientY,
      startedAt: Date.now(),
      moved: false,
      block: blockShellFromTarget(root, e.target),
    };
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    if (
      Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) >
      TAP_MAX_DISTANCE_PX
    ) {
      gesture.moved = true;
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    const ended = gesture;
    gesture = null;
    if (ended.moved) return;
    if (Date.now() - ended.startedAt > TAP_MAX_MS) return;
    const upBlock = blockShellFromTarget(root, e.target);
    if (!ended.block || !upBlock) {
      // Tapping outside a visual dismisses a revealed chip.
      setRevealed(null);
      return;
    }
    if (upBlock !== ended.block) return;
    // Reveal only; the same gesture must not activate the button. A second
    // tap lands on the now-visible button and opens the download dialog.
    setRevealed(ended.block);
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (gesture && e.pointerId === gesture.pointerId) gesture = null;
  };

  const onScroll = () => {
    if (revealed) setRevealed(null);
  };

  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerCancel);
  window.addEventListener("scroll", onScroll, true);

  return {
    destroy() {
      destroyed = true;
      gesture = null;
      if (revealed) {
        revealed.classList.remove("is-revealed");
        revealed = null;
      }
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("scroll", onScroll, true);
      for (const control of controls.values()) {
        control.tooltipDestroy();
        // Restore the block to its original parent so Svelte's {@html}
        // block keeps ownership of the node on the next DOM update, then
        // drop the temporary shell/button.
        const parent = control.shell.parentNode;
        if (parent) {
          if (control.block.parentNode === control.shell) {
            parent.insertBefore(control.block, control.shell);
          }
          parent.removeChild(control.shell);
        }
      }
      controls.clear();
    },
    setButtonState(id, state) {
      const control = controls.get(id);
      if (!control) return;
      const pending = state === "pending";
      control.pending = pending;
      control.button.classList.toggle("is-pending", pending);
      if (pending) control.button.setAttribute("aria-busy", "true");
      else control.button.removeAttribute("aria-busy");
    },
    setDialogOpen(openId) {
      for (const [id, control] of controls) {
        const open = openId !== null && id === openId;
        control.button.setAttribute("aria-expanded", open ? "true" : "false");
        control.shell.classList.toggle("is-dialog-open", open);
      }
    },
  };
}
