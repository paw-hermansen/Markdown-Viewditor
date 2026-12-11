<script module lang="ts">
  /** One actionable row; `hint` is the keyboard shortcut label, if any. */
  export interface TabMenuItem {
    id: string;
    label: string;
    hint?: string;
    disabled?: boolean;
    run: () => void;
  }

  export type TabMenuEntry = TabMenuItem | { separator: true };
</script>

<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { listNav, popup } from '$lib/utils/popup';

  interface Props {
    /** Cursor point (viewport coords) the menu opens at. */
    x: number;
    y: number;
    items: TabMenuEntry[];
    onClose: () => void;
    /** Focus target to return to when the menu closes (the tab button). */
    restoreFocus?: () => void;
  }

  let { x, y, items, onClose, restoreFocus }: Props = $props();

  let menu: HTMLDivElement;
  let probe: HTMLDivElement;

  const enabled = (e: TabMenuEntry): e is TabMenuItem =>
    'separator' in e ? false : !e.disabled;

  function buttons(): HTMLButtonElement[] {
    return [...menu.querySelectorAll<HTMLButtonElement>('button.item')];
  }

  function handleActivate(item: TabMenuItem) {
    // Close first: focus returns to the tab before the action (which may
    // open a dialog) runs.
    onClose();
    item.run();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      onClose();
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
  onDestroy(() => restoreFocus?.());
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
  }}
  onkeydown={handleKeydown}
>
  {#each items as entry, i (i)}
    {#if 'separator' in entry}
      <div class="sep" role="separator"></div>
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

<style>
  .menu-probe {
    position: fixed;
    width: 0;
    height: 0;
    pointer-events: none;
  }

  .menu {
    position: fixed;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 4px;
    min-width: 180px;
    overflow-y: auto;
    z-index: 100;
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
    border-radius: 4px;
    background: transparent;
    color: var(--text-primary);
    font-size: 13px;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  .item:hover:not(.disabled),
  .item:focus-visible {
    background: var(--bg-hover);
    outline: none;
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

  .sep {
    height: 1px;
    margin: 4px 8px;
    background: var(--border);
  }
</style>
