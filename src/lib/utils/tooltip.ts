/**
 * `use:tooltip` — upgrades a control's native `title` tooltip to the
 * in-house one (stores/tooltip.svelte.ts + components/Tooltip.svelte).
 * Content is either the string shown as-is (with a trailing shortcut
 * parsed into keycap chips) or `{ main, sub }` for a two-line display.
 *
 * The `title` attribute stays in the DOM (tests and assistive tech rely on
 * it); it is removed only while the pointer or keyboard focus is on the
 * element so the OS tooltip can never appear next to ours. Controls that
 * are disabled fire no pointer events, so their `title` is never removed —
 * the native tooltip remains their fallback.
 */
import type { Action } from "svelte/action";
import {
  scheduleTooltip,
  showTooltip,
  hideTooltip,
  type TooltipContent,
} from "$lib/stores/tooltip.svelte";

function contentOf(
  node: HTMLElement,
  param: TooltipContent | undefined,
): TooltipContent {
  return param ?? node.getAttribute("title") ?? "";
}

export const tooltip: Action<HTMLElement, TooltipContent | undefined> = (
  node,
  param,
) => {
  let savedTitle: string | null = null;

  function suppressNative(): void {
    if (node.hasAttribute("title")) {
      savedTitle = node.getAttribute("title");
      node.removeAttribute("title");
    }
  }

  function restoreNative(): void {
    if (savedTitle != null && !node.hasAttribute("title")) {
      node.setAttribute("title", savedTitle);
    }
    savedTitle = null;
  }

  function onPointerEnter(e: PointerEvent): void {
    // No tooltips while a drag is in progress (parity with native titles).
    if (e.buttons > 0) return;
    const content = contentOf(node, param);
    suppressNative();
    scheduleTooltip(node, content);
  }

  function onPointerLeave(): void {
    hideTooltip();
    restoreNative();
  }

  function onPointerDown(): void {
    hideTooltip();
    restoreNative();
  }

  function onFocusIn(): void {
    // Mouse clicks focus too; only keyboard focus shows a tooltip.
    if (!node.matches(":focus-visible")) return;
    const content = contentOf(node, param);
    suppressNative();
    showTooltip(node, content);
  }

  function onFocusOut(): void {
    hideTooltip();
    restoreNative();
  }

  function onScrollOrKey(): void {
    hideTooltip();
    restoreNative();
  }

  node.addEventListener("pointerenter", onPointerEnter);
  node.addEventListener("pointerleave", onPointerLeave);
  node.addEventListener("pointerdown", onPointerDown);
  node.addEventListener("focusin", onFocusIn);
  node.addEventListener("focusout", onFocusOut);
  // Capture phase: any scroll anywhere dismisses; Escape too.
  window.addEventListener("scroll", onScrollOrKey, true);
  window.addEventListener("keydown", onScrollOrKey, true);

  return {
    update(newParam?: TooltipContent) {
      param = newParam;
    },
    destroy() {
      hideTooltip();
      restoreNative();
      node.removeEventListener("pointerenter", onPointerEnter);
      node.removeEventListener("pointerleave", onPointerLeave);
      node.removeEventListener("pointerdown", onPointerDown);
      node.removeEventListener("focusin", onFocusIn);
      node.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("scroll", onScrollOrKey, true);
      window.removeEventListener("keydown", onScrollOrKey, true);
    },
  };
};
