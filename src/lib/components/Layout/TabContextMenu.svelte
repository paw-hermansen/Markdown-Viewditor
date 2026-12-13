<script module lang="ts">
  /** One actionable row; `hint` is the keyboard shortcut label, if any. */
  export interface TabMenuItem {
    id: string;
    label: string;
    hint?: string;
    disabled?: boolean;
    run: () => void;
  }

  /** A row that opens a nested menu (e.g. "Move to Window ▸"). */
  export interface TabMenuSub {
    id: string;
    label: string;
    hint?: string;
    disabled?: boolean;
    items: TabMenuEntry[];
  }

  export type TabMenuEntry = TabMenuItem | TabMenuSub | { separator: true };
</script>

<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { listNav, popup } from '$lib/utils/popup';
  // Self-import: the nested menu is the same component (recursion).
  import TabContextMenu from './TabContextMenu.svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    /** Cursor point (viewport coords) the menu opens at. */
    x: number;
    y: number;
    items: TabMenuEntry[];
    onClose: () => void;
    /** Focus target to return to when the menu closes (the tab button). */
    restoreFocus?: () => void;
    /**
     * Close the whole menu chain (used when an item runs). A submenu passes
     * its parent's close function so a nested action dismisses everything.
     * Defaults to `onClose`.
     */
    closeAll?: () => void;
  }

  let { x, y, items, onClose, restoreFocus, closeAll }: Props = $props();

  let menu: HTMLDivElement;
  let probe: HTMLDivElement;
  // The open submenu (nested TabContextMenu), if any. `id` keys the nested
  // instance: switching rows must rebuild it at the new row — a kept-alive
  // popup only places itself once (at mount) and would stay where the
  // previous row opened it.
  let sub = $state<{ id: string; items: TabMenuEntry[]; x: number; y: number } | null>(null);
  let subWrap = $state<HTMLDivElement | undefined>();
  let subRow: HTMLButtonElement | null = null;
  let subCloseTimer: ReturnType<typeof setTimeout> | null = null;

  const isSep = (e: TabMenuEntry): e is { separator: true } => 'separator' in e;
  const isSub = (e: TabMenuEntry): e is TabMenuSub => 'items' in e;

  function enabled(e: TabMenuEntry): e is TabMenuItem | TabMenuSub {
    return !isSep(e) && !e.disabled;
  }

  function buttons(): HTMLButtonElement[] {
    return [...menu.querySelectorAll<HTMLButtonElement>('button.item')];
  }

  function handleActivate(item: TabMenuItem) {
    // Close first: focus returns to the tab before the action (which may
    // open a dialog) runs. A submenu's action dismisses the whole chain.
    (closeAll ?? onClose)();
    item.run();
  }

  // ── Submenus ────────────────────────────────────────────────────────────
  // Hover opens a nested menu at the row's right edge (the shared popup
  // placement clamps it to the viewport); leaving both the row and the
  // submenu closes it after a grace delay. ArrowRight/ArrowLeft do the
  // same from the keyboard.

  function openSub(entry: TabMenuSub, row: HTMLButtonElement) {
    const rect = row.getBoundingClientRect();
    cancelSubClose(); // switching rows must not let the old timer fire
    subRow = row;
    sub = { id: entry.id, items: entry.items, x: rect.right - 4, y: rect.top - 4 };
  }

  function closeSub() {
    sub = null;
    subRow = null;
    if (subCloseTimer) {
      clearTimeout(subCloseTimer);
      subCloseTimer = null;
    }
  }

  /** Open-on-activate: hover may have opened it already — a click on the
   *  same row must not flip the submenu shut. */
  function activateSub(entry: TabMenuSub, row: HTMLButtonElement) {
    if (sub && subRow === row) return;
    openSub(entry, row);
  }

  function scheduleSubClose() {
    if (subCloseTimer) clearTimeout(subCloseTimer);
    // Grace period so the diagonal trip to the submenu does not drop it.
    subCloseTimer = setTimeout(closeSub, 200);
  }

  function cancelSubClose() {
    if (subCloseTimer) {
      clearTimeout(subCloseTimer);
      subCloseTimer = null;
    }
  }

  /** Keydown from inside the submenu bubbles here (separate DOM subtree). */
  function handleSubKeydown(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft') return;
    e.preventDefault();
    e.stopPropagation();
    const row = subRow;
    closeSub();
    row?.focus();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      onClose();
      return;
    }
    const focused = document.activeElement as HTMLElement | null;
    const row = focused?.closest?.('button.item[data-sub]') as HTMLButtonElement | null;
    if (row && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const entry = items.find((i) => !isSep(i) && i.id === row.dataset.sub);
      if (e.key === 'ArrowRight' && entry && isSub(entry) && !entry.disabled) {
        openSub(entry, row);
      } else if (e.key === 'ArrowLeft') {
        closeSub();
      }
      return;
    }
    const els = buttons();
    listNav(e, els, els.indexOf(document.activeElement as HTMLButtonElement));
  }

  onMount(() => {
    // First enabled item, like a native menu.
    buttons().find((b) => !b.classList.contains('disabled'))?.focus();
  });

  // Focus restore lives here, not in the popup's focus config: the action
  // re-creates its controller (and would restore) whenever its config
  // expression re-evaluates — only actual teardown may move focus.
  onDestroy(() => {
    cancelSubClose();
    restoreFocus?.();
  });
</script>

<!-- Zero-size probe at the cursor: the popup's anchor ("cursor" mode)
     measures it as the trigger rect, so the menu opens exactly here and
     the shared placement contract (viewport clamp, up-flip) does the rest. -->
<div class="menu-probe" bind:this={probe} style="left: {x}px; top: {y}px"></div>

<div
  class="menu"
  role="menu"
  tabindex="-1"
  bind:this={menu}
  use:popup={{
    anchor: 'cursor',
    clip: 'viewport',
    position: 'fixed',
    openDirection: 'flip',
    align: 'left',
    gap: 0,
    minWidth: 180,
    getTrigger: () => probe,
    onDismiss: onClose,
    // The submenu lives outside this menu's DOM (the overflow clipping
    // would cut it off) — hovering it must not dismiss the parent menu.
    getExtraElements: () => (subWrap ? [subWrap] : []),
  }}
  onkeydown={handleKeydown}
>
  {#each items as entry, i (i)}
    {#if isSep(entry)}
      <div class="sep" role="separator"></div>
    {:else if isSub(entry)}
      <button
        class="item"
        class:disabled={entry.disabled}
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={sub?.id === entry.id}
        aria-disabled={entry.disabled}
        data-sub={entry.id}
        onmouseenter={(e) => {
          if (enabled(entry)) openSub(entry, e.currentTarget);
        }}
        onmouseleave={scheduleSubClose}
        onclick={(e) => {
          // The opening click must not reach the submenu's own outside-click
          // dismissal as the event bubbles to document — it would close the
          // menu in the same dispatch it opened (the "submenu never opens"
          // bug).
          e.stopPropagation();
          if (enabled(entry)) activateSub(entry, e.currentTarget);
        }}
      >
        <span class="label">{entry.label}</span>
        <span class="chevron" aria-hidden="true"><Icon name="chevron-right" size={12} /></span>
      </button>
    {:else}
      <button
        class="item"
        class:disabled={entry.disabled}
        role="menuitem"
        aria-disabled={entry.disabled}
        onclick={() => {
          if (enabled(entry)) handleActivate(entry);
        }}
      >
        <span class="label">{entry.label}</span>
        {#if entry.hint}<kbd class="hint">{entry.hint}</kbd>{/if}
      </button>
    {/if}
  {/each}
</div>

{#if sub}
  <!-- Zero-size container: it only exists so hovering the submenu keeps the
       chain open (the hover chain follows the DOM, not the layout box). -->
  <div
    class="sub-anchor"
    bind:this={subWrap}
    onmouseenter={cancelSubClose}
    onmouseleave={scheduleSubClose}
    onkeydown={handleSubKeydown}
    role="presentation"
  >
    {#key sub.id}
      <TabContextMenu
        x={sub.x}
        y={sub.y}
        items={sub.items}
        onClose={closeSub}
        closeAll={closeAll ?? onClose}
      />
    {/key}
  </div>
{/if}

<style>
  .menu-probe {
    position: fixed;
    width: 0;
    height: 0;
    pointer-events: none;
  }

  .sub-anchor {
    position: fixed;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    /* Fixed positioning creates a stacking context, so the nested menu's
       own z-index is scoped *inside* this wrapper. Without an explicit
       z-index here the wrapper stacks at level 0 — below the app's
       position: relative panes (MAIN.content, .viewer-wrapper) which come
       later in DOM order — and the submenu paints invisibly behind the
       document. Must stay above the menu's own layer (--z-dropdown). */
    z-index: calc(var(--z-dropdown) + 1);
  }

  .menu {
    animation: fade-in 100ms ease-out;
    position: fixed;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 4px;
    min-width: 180px;
    overflow-y: auto;
    z-index: var(--z-dropdown);
    box-shadow: var(--shadow-md);
  }

  .item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
    width: 100%;
    padding: 7px 12px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-primary);
    font-size: 13px;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
    transition: background 150ms ease-in-out;
  }

  .item:hover:not(.disabled) {
    background: var(--bg-hover);
  }

  .item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .item.disabled {
    color: var(--text-secondary);
    opacity: 0.5;
    cursor: default;
  }

  .hint {
    color: var(--text-secondary);
    font-size: 11px;
    font-family: inherit;
  }

  .chevron {
    color: var(--text-secondary);
    font-size: 13px;
  }

  .sep {
    height: 1px;
    margin: 4px 8px;
    background: var(--border);
  }
</style>
