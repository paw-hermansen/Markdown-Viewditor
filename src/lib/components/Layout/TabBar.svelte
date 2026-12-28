<script lang="ts">
  import { tabsState, tabPath, tabDirty, moveTab, moveTabBy } from '$lib/stores/tabs.svelte';
  import { tabLabels } from '$lib/utils/tab-labels';
  import { shortcutLabelFor } from '$lib/commands/registry.svelte';
  import { toast } from '$lib/stores/toast.svelte';
  import { isMacPlatform } from '$lib/utils/keyboard';
  import { invoke } from '@tauri-apps/api/core';
  import { currentWindowLabel } from '$lib/utils/window-label';
  import { untrack } from 'svelte';
  import { tooltip } from '$lib/utils/tooltip';
  import Icon from '../Icon.svelte';
  import { writeText } from '@tauri-apps/plugin-clipboard-manager';
  import { revealItemInDir } from '@tauri-apps/plugin-opener';
  import TabContextMenu, { type TabMenuEntry } from './TabContextMenu.svelte';
  import { createFlipSprings } from '$lib/utils/flip-springs';
  import { TabDrag, type TabItem } from "$lib/utils/tab-drag.svelte";

  interface Props {
    onSelect: (id: number) => void;
    onClose: (id: number) => void;
    /** Close every tab except `id` (unsaved prompts; Cancel aborts the batch). */
    onCloseOthers: (id: number) => void;
    /** Close the tabs right of `id` in visible order (same prompt rules). */
    onCloseToRight: (id: number) => void;
    /** Move tab `id` to window `target` (null = a fresh "New Window"). */
    onMoveToWindow: (id: number, target: string | null) => void;
    /** Copy tab `id` to window `target` (null = a fresh "New Window"). */
    onCopyToWindow: (id: number, target: string | null) => void;
  }

  let {
    onSelect,
    onClose,
    onCloseOthers,
    onCloseToRight,
    onMoveToWindow,
    onCopyToWindow,
  }: Props = $props();

  let strip: HTMLDivElement;
  let canLeft = $state(false);
  let canRight = $state(false);
  // The open context menu (right-click, Shift+F10, or the touch hold).
  let menu = $state<{ id: number; x: number; y: number } | null>(null);

  // State read directly from stores (StatusBar precedent).
  const labels = $derived(tabLabels(tabsState.tabs.map(tabPath)));

  /**
   * The tab elements paired with their ids, in tab order. Order comes from
   * the store (a reorder splices it synchronously, while the DOM catches up
   * on the next flush), so drag decorations track the live arrangement.
   */
  function tabItems(): TabItem[] {
    if (!strip) return [];
    return tabsState.tabs.flatMap((tab) => {
      const el = strip.querySelector<HTMLElement>(`.tab[data-id="${tab.id}"]`);
      return el ? [{ id: tab.id, el }] : [];
    });
  }

  // ── Drag to reorder ─────────────────────────────────────────────────────
  // Pointer + touch gestures, edge auto-scroll, the yield/hysteresis swap
  // thresholds and the squeeze/tilt decorations live in TabDrag (see
  // $lib/utils/tab-drag.svelte.ts). The event attributes stay on the tabs so the
  // close button's stopPropagation contract is untouched; reordering is a
  // live `moveTab` splice — it never activates a tab.
  const drag = new TabDrag({
    tabs: tabItems,
    strip: () => strip,
    move: (id, to) => moveTab(id, to),
    openMenu: openMenuFor,
    onScroll: updateOverflow,
  });

  function handleSelect(id: number) {
    // Swallow the click a just-finished drag ends with (it would select).
    if (drag.consumeClick()) return;
    onSelect(id);
  }

  // ── Context menu ────────────────────────────────────────────────────────
  // Right-click (mouse), Shift+F10 / the ContextMenu key, or the touch hold.
  // Acts on the *pressed* tab and never activates it.

  function openMenuFor(id: number, x: number, y: number) {
    menu = { id, x, y };
  }

  // Named (stable) callbacks: inline arrows would re-create the menu's
  // popup controller on every TabBar re-render while it is open.
  function closeMenu() {
    menu = null;
  }

  function restoreMenuFocus() {
    if (!menu) return;
    strip
      .querySelector<HTMLButtonElement>(`.tab[data-id="${menu.id}"] .tab-label`)
      ?.focus();
  }

  function handleLabelKeydown(e: KeyboardEvent, id: number) {
    if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
    e.preventDefault();
    const rect = tabItems()
      .find((t) => t.id === id)
      ?.el.getBoundingClientRect();
    openMenuFor(id, (rect?.left ?? 0) + 8, rect?.bottom ?? 0);
  }

  // Windows names its file manager, macOS its Finder; elsewhere the honest
  // description of what happens (Linux has no reveal-with-selection).
  const revealLabel = /Windows/i.test(navigator?.userAgent ?? '')
    ? 'Reveal in File Explorer'
    : isMacPlatform()
      ? 'Reveal in Finder'
      : 'Open Containing Folder';

  /** Leaf file actions: no page state, so the menu runs them directly. */
  async function copyPath(path: string) {
    try {
      await writeText(path);
      toast.info('Path copied');
    } catch (e) {
      toast.error('Failed to copy the path', String(e));
    }
  }

  async function reveal(path: string) {
    try {
      await revealItemInDir(path);
    } catch (e) {
      toast.error('Failed to open the containing folder', String(e));
    }
  }

  // Other windows for the Move/Copy submenus, refreshed whenever the menu
  // opens — windows come and go between openings. Titles are the windows'
  // active tab names (reported via the window registry).
  let windowChoices = $state<{ label: string; title: string }[]>([]);

  const ownLabel = currentWindowLabel;

  $effect(() => {
    if (!menu) return;
    // Outside Tauri there is one window and "main" is the truth.
    const me = ownLabel() ?? "main";
    void invoke<{ label: string; title: string }[]>('list_windows')
      .then((wins) => {
        windowChoices = wins.filter((w) => w.label !== me);
      })
      .catch(() => {
        // The submenu degrades to its "New Window" entry.
      });
  });

  /** Window rows + "New Window" for one of the transfer submenus. */
  function windowSubmenu(
    id: number,
    run: (target: string | null) => void,
  ): TabMenuEntry[] {
    return [
      ...windowChoices.map((w) => ({
        id: `win-${w.label}`,
        label: w.title,
        run: () => run(w.label),
      })),
      ...(windowChoices.length > 0
        ? ([{ separator: true }] as TabMenuEntry[])
        : []),
      { id: 'new-window', label: 'New Window', run: () => run(null) },
    ];
  }

  const menuItems = $derived.by((): TabMenuEntry[] => {
    const m = menu;
    if (!m) return [];
    const { id } = m;
    const { tabs } = tabsState;
    const at = tabs.findIndex((t) => t.id === id);
    const path = at < 0 ? null : tabPath(tabs[at]);
    return [
      {
        id: 'close',
        label: 'Close Tab',
        hint: shortcutLabelFor('tab.close'),
        run: () => onClose(id),
      },
      {
        id: 'close-others',
        label: 'Close Other Tabs',
        disabled: tabs.length < 2,
        run: () => onCloseOthers(id),
      },
      {
        id: 'close-right',
        label: 'Close Tabs to the Right',
        disabled: at < 0 || at >= tabs.length - 1,
        run: () => onCloseToRight(id),
      },
      { separator: true },
      {
        id: 'move-left',
        label: 'Move Left',
        hint: shortcutLabelFor('tab.moveLeft'),
        disabled: at <= 0,
        run: () => moveTabBy(id, -1),
      },
      {
        id: 'move-right',
        label: 'Move Right',
        hint: shortcutLabelFor('tab.moveRight'),
        disabled: at >= tabs.length - 1,
        run: () => moveTabBy(id, 1),
      },
      { separator: true },
      {
        id: 'move-to-window',
        label: 'Move to Window',
        items: windowSubmenu(id, (target) => onMoveToWindow(id, target)),
      },
      {
        id: 'copy-to-window',
        label: 'Copy to Window',
        items: windowSubmenu(id, (target) => onCopyToWindow(id, target)),
      },
      { separator: true },
      {
        id: 'copy-path',
        label: 'Copy Path',
        disabled: !path,
        run: () => {
          if (path) void copyPath(path);
        },
      },
      {
        id: 'reveal',
        label: revealLabel,
        disabled: !path,
        run: () => {
          if (path) void reveal(path);
        },
      },
    ];
  });

  function updateOverflow() {
    canLeft = strip.scrollLeft > 0;
    canRight = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
  }

  function handleWheel(e: WheelEvent) {
    // Ctrl/Cmd+wheel is the app zoom (handleZoomWheel on window).
    if (e.ctrlKey || e.metaKey) return;
    strip.scrollLeft += e.deltaY || e.deltaX;
  }

  // Re-measure when the strip resizes or the tab set/labels change.
  $effect(() => {
    void labels;
    updateOverflow();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(strip);
    return () => observer.disconnect();
  });

  // Keep the active tab in view.
  $effect(() => {
    void tabsState.activeId;
    strip.querySelector('.tab.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });

  // ── FLIP: tabs slide into their new slots on any reorder ────────────────
  // Positions are captured before the DOM patch ($effect.pre) and compared
  // after ($effect); each tab's delta becomes a spring that flies its offset
  // back to zero with momentum. The instantaneous jump a reorder needs (the
  // tab must visually continue from where it was) is kept OUTSIDE the spring
  // in the engine, so an interrupted spring keeps its velocity — whiplashing
  // a tab between slots chains the motion instead of restarting it. Covers
  // drag reorders, the move-tab commands and insert/remove shifts alike.
  // Springs are JS-driven, so the app.css reduced-motion override doesn't
  // reach them — the engine checks explicitly.
  let springVersion = $state(0);
  const flip = createFlipSprings({
    // Bumped when a spring is created so the repaint effect picks it up.
    onCreate: () => springVersion++,
  });

  $effect.pre(() => {
    void tabsState.tabs.map((t) => t.id);
    flip.capture(tabItems());
  });

  // One-shot per reorder: fold each layout delta into the tab's jump and
  // re-target its spring (the repaint effect handles the frames after).
  $effect(() => {
    void tabsState.tabs.map((t) => t.id);
    flip.commit(tabItems());
    // untracked: painting must not subscribe this effect to the springs'
    // ticks — it would re-fold the same delta on every frame.
    untrack(() => flip.paint(tabItems()));
  });

  // Per-frame repaint while any spring flies (paint reads the springs'
  // reactive `current`, so this re-runs on every tick).
  $effect(() => {
    void springVersion;
    flip.paint(tabItems());
  });
</script>

<div class="tab-bar" class:can-left={canLeft} class:can-right={canRight}>
  <div class="tab-strip" role="tablist" bind:this={strip} onwheel={handleWheel} onscroll={updateOverflow}>
    {#each tabsState.tabs as tab, i (tab.id)}
      <div
        class="tab"
        class:active={tab.id === tabsState.activeId}
        class:pressed={tab.id === drag.pressedId}
        class:holding={tab.id === drag.holdingId}
        class:dragging={tab.id === drag.dragId}
        class:squeezed={drag.squeezeIds.includes(tab.id)}
        role="presentation"
        data-id={tab.id}
        onmousedown={(e) => drag.mouseDown(e, tab.id)}
        ontouchstart={(e) => drag.touchStart(e, tab.id)}
        oncontextmenu={(e) => drag.contextMenu(e, tab.id)}
      >
        <button
          class="tab-label"
          role="tab"
          aria-selected={tab.id === tabsState.activeId}
          use:tooltip
          title={tabPath(tab) ?? labels[i]}
          onclick={() => handleSelect(tab.id)}
          onkeydown={(e) => handleLabelKeydown(e, tab.id)}
        >{labels[i]}{#if tabDirty(tab)}<span class="dirty"> ●</span>{/if}</button>
        <button
          class="tab-close"
          use:tooltip
          title="Close"
          aria-label="Close {labels[i]}"
          onmousedown={(e) => e.stopPropagation()}
          ontouchstart={(e) => e.stopPropagation()}
          onclick={() => onClose(tab.id)}
        >
          <Icon name="x" size={10} strokeWidth={2.5} />
        </button>
      </div>
    {/each}
  </div>
  {#if menu}
    <TabContextMenu
      x={menu.x}
      y={menu.y}
      items={menuItems}
      onClose={closeMenu}
      restoreFocus={restoreMenuFocus}
    />
  {/if}
</div>

<style>
  .tab-bar {
    position: relative;
    display: flex;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border);
    user-select: none;
    -webkit-user-select: none;
  }

  .tab-strip {
    display: flex;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tab-strip::-webkit-scrollbar {
    display: none;
  }

  /* Scroll indicators: a fade with a chevron on each side that has more tabs. */
  .tab-bar::before,
  .tab-bar::after {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 24px;
    display: none;
    align-items: center;
    color: var(--text-secondary);
    pointer-events: none;
    z-index: 1;
  }

  .tab-bar.can-left::before {
    content: '‹';
    display: flex;
    left: 0;
    padding-left: 4px;
    background: linear-gradient(to right, var(--bg-secondary) 50%, transparent);
  }

  .tab-bar.can-right::after {
    content: '›';
    display: flex;
    right: 0;
    justify-content: flex-end;
    padding-right: 4px;
    background: linear-gradient(to left, var(--bg-secondary) 50%, transparent);
  }

  /* Shrinks from the full label down to just the close button, then the
     strip scrolls. The explicit min-width overrides the min-content size. */
  .tab {
    display: flex;
    align-items: center;
    flex: 0 1 auto;
    min-width: 28px;
    border-right: 1px solid var(--border);
    color: var(--text-secondary);
    position: relative;
    cursor: grab;
    transition:
      background 150ms ease-in-out,
      translate 150ms ease-in-out,
      scale 150ms ease-in-out,
      rotate 150ms ease-out,
      box-shadow 150ms ease-in-out;
  }

  .tab:hover {
    background: var(--bg-hover);
  }

  .tab.active {
    background: var(--bg-primary);
    color: var(--text-primary);
    box-shadow: inset 0 -2px 0 var(--accent);
  }

  /* Pressed: the tab is in hand — the pick-up affordance that says "this
     can be moved" before the drag itself starts. */
  .tab.pressed {
    background: var(--bg-tertiary);
    translate: 0 1px;
    cursor: grabbing;
  }

  /* Touch hold progress: the tab lifts into the drag at LONG_PRESS_MS and
     the bar completes at HOLD_MENU_MS (menu). Keep the duration in sync
     with HOLD_MENU_MS in $lib/utils/tab-drag.svelte.ts. */
  .tab.holding::after {
    content: '';
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    background: var(--accent);
    animation: hold-progress 800ms linear forwards;
  }

  @keyframes hold-progress {
    from {
      width: 0;
    }
    to {
      width: 100%;
    }
  }

  /* While reordering, the tab is lifted out of the strip as a raised card
     that trails the pointer, tilting with drag velocity (set inline) and
     ramping to its lifted scale/shadow. The lift uses the independent
     translate/scale/rotate properties so FLIP transform animations can
     compose with it. */
  .tab.dragging {
    background: var(--bg-primary);
    color: var(--text-primary);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-lg);
    translate: 0 -4px;
    scale: 1.05;
    z-index: 2;
    cursor: grabbing;
  }

  /* The two tabs the dragged one is wedged between give a little room. */
  .tab.squeezed {
    scale: 0.96;
  }

  .tab-label {
    flex: 0 1 auto;
    min-width: 0;
    padding: 8px 4px 8px 12px;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 13px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: inherit;
  }

  .dirty {
    color: var(--accent);
  }

  .tab-close {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    width: 20px;
    height: 20px;
    margin-right: 4px;
    padding: 0;
    border: none;
    border-radius: var(--radius-xs);
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  .tab-close:hover {
    background: var(--bg-tertiary);
    color: var(--text-primary);
  }

  .tab-label:focus-visible,
  .tab-close:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
</style>
