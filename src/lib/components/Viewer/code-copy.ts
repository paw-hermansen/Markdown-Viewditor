/**
 * Viewer-only DOM controller for code-block Copy controls.
 *
 * The renderer marks each code-producing `<pre>` with `data-code-copy="<id>"`
 * and returns the raw sources alongside the HTML. This module wraps each
 * marked block in a shell, appends a real button outside the scrolling
 * `<pre>` (so it stays pinned and never enters copied/selected text), and
 * drives copy feedback plus tap-to-reveal on hybrid touch devices.
 *
 * The DOM is rebuilt wholesale for every Viewer render; `destroy()` clears
 * timers, listeners and tooltip state before the next render attaches fresh
 * controls.
 */
import type { IconName } from "$lib/components/Icon.svelte";
import { iconPaths } from "$lib/components/Icon.svelte";
import type { CodeBlockSource } from "$lib/utils/code-block-copy";
import { codeCopyLabel, codeLanguageLabel } from "$lib/utils/code-block-copy";
import { tooltip } from "$lib/utils/tooltip";
import { hideTooltip } from "$lib/stores/tooltip.svelte";

export interface CodeCopyOptions {
  root: HTMLElement;
  blocks: CodeBlockSource[];
  /** Writes the exact plain-text source to the system clipboard. */
  copyText: (source: string) => Promise<void>;
  /** Announces a successful copy (polite live region is owned by the Viewer). */
  announce?: (message: string) => void;
  /** Reports a failed clipboard write (the Viewer shows an error toast). */
  onCopyError?: (block: CodeBlockSource, error: unknown) => void;
}

export interface CodeCopyController {
  destroy(): void;
}

type CopyState = "idle" | "copied" | "error";

interface BlockControl {
  meta: CodeBlockSource;
  pre: HTMLElement;
  shell: HTMLElement;
  button: HTMLButtonElement;
  iconHost: HTMLSpanElement;
  label: HTMLSpanElement;
  tooltipDestroy: () => void;
  pending: boolean;
  state: CopyState;
  timer: ReturnType<typeof setTimeout> | null;
}

interface PointerGesture {
  pointerId: number;
  pointerType: string;
  x: number;
  y: number;
  startedAt: number;
  moved: boolean;
  block: HTMLElement | null;
}

const COPY_STATUS_MS = 1600;
const TAP_MAX_MS = 600;
const TAP_MAX_DISTANCE_PX = 10;

function iconSvgMarkup(name: IconName): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" ` +
    `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true" focusable="false">${iconPaths(name)}</svg>`
  );
}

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
  const shell = target.closest<HTMLElement>(".code-copy-block");
  return shell && root.contains(shell) ? shell : null;
}

export function attachCodeCopy(options: CodeCopyOptions): CodeCopyController {
  const { root, blocks, copyText, announce, onCopyError } = options;
  const controls = new Map<number, BlockControl>();
  let destroyed = false;

  const setState = (control: BlockControl, state: CopyState) => {
    control.state = state;
    control.button.classList.toggle("is-copied", state === "copied");
    control.button.classList.toggle("is-error", state === "error");
    const icon: IconName =
      state === "copied"
        ? "check"
        : state === "error"
          ? "alert-circle"
          : "copy";
    control.iconHost.innerHTML = iconSvgMarkup(icon);
    control.label.textContent =
      state === "copied" ? "Copied" : state === "error" ? "Copy failed" : "";
  };

  const clearStatusTimer = (control: BlockControl) => {
    if (control.timer !== null) {
      clearTimeout(control.timer);
      control.timer = null;
    }
  };

  const scheduleIdle = (control: BlockControl) => {
    clearStatusTimer(control);
    control.timer = setTimeout(() => {
      control.timer = null;
      if (destroyed || !control.button.isConnected) return;
      if (!control.pending) setState(control, "idle");
    }, COPY_STATUS_MS);
  };

  const activate = async (control: BlockControl) => {
    if (destroyed || control.pending) return;
    hideTooltip();
    clearStatusTimer(control);
    control.pending = true;
    control.button.classList.add("is-pending");
    control.button.setAttribute("aria-busy", "true");
    try {
      await copyText(control.meta.source);
      if (destroyed || !control.button.isConnected) return;
      control.pending = false;
      control.button.classList.remove("is-pending");
      control.button.removeAttribute("aria-busy");
      setState(control, "copied");
      const language = codeLanguageLabel(control.meta.language);
      announce?.(language ? `${language} code copied` : "Code copied");
      scheduleIdle(control);
    } catch (error) {
      if (destroyed || !control.button.isConnected) return;
      control.pending = false;
      control.button.classList.remove("is-pending");
      control.button.removeAttribute("aria-busy");
      setState(control, "error");
      onCopyError?.(control.meta, error);
      scheduleIdle(control);
    }
  };

  for (const meta of blocks) {
    if (!Number.isInteger(meta.id) || meta.id < 0) continue;
    const pre = root.querySelector<HTMLElement>(
      `pre[data-code-copy="${meta.id}"]`,
    );
    if (!pre || pre.closest(".code-copy-block")) continue;

    const shell = document.createElement("div");
    shell.className = "code-copy-block";
    shell.dataset.codeCopyBlock = String(meta.id);
    pre.replaceWith(shell);
    shell.appendChild(pre);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy-btn";
    const labelText = codeCopyLabel(meta.language);
    button.setAttribute("aria-label", labelText);
    button.title = labelText;

    const iconHost = document.createElement("span");
    iconHost.className = "code-copy-icon";
    iconHost.setAttribute("aria-hidden", "true");
    iconHost.innerHTML = iconSvgMarkup("copy");
    const label = document.createElement("span");
    label.className = "code-copy-label";
    label.setAttribute("aria-hidden", "true");
    button.append(iconHost, label);

    const control: BlockControl = {
      meta,
      pre,
      shell,
      button,
      iconHost,
      label,
      tooltipDestroy: attachTooltip(button),
      pending: false,
      state: "idle",
      timer: null,
    };
    controls.set(meta.id, control);
    button.addEventListener("click", () => {
      void activate(control);
    });
    shell.appendChild(button);
  }

  if (controls.size === 0) {
    return {
      destroy() {
        destroyed = true;
      },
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
      // Tapping outside a code block dismisses a revealed chip.
      setRevealed(null);
      return;
    }
    if (upBlock !== ended.block) return;
    // Reveal only; the same gesture must not activate Copy. A second tap
    // lands on the now-visible button and fires its normal click.
    setRevealed(ended.block);
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (gesture && e.pointerId === gesture.pointerId) gesture = null;
  };

  const onScroll = () => {
    if (revealed) setRevealed(null);
  };

  // Window-level pointerdown also dismisses a revealed chip when the tap lands
  // on Viewer chrome outside the rendered document; pointerdown inside the
  // document still starts the tap-to-reveal gesture.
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
        clearStatusTimer(control);
        control.tooltipDestroy();
        // Restore the `<pre>` to its original parent so Svelte's {@html}
        // block keeps ownership of the node on the next DOM update, then
        // drop the temporary shell/button.
        const parent = control.shell.parentNode;
        if (parent) {
          if (control.pre.parentNode === control.shell) {
            parent.insertBefore(control.pre, control.shell);
          }
          parent.removeChild(control.shell);
        }
      }
      controls.clear();
    },
  };
}
