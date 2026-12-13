<script module lang="ts">
  export interface Choice<T extends string> {
    value: T;
    label: string;
    description?: string;
  }
</script>

<script lang="ts" generics="T extends string">
  import type { Snippet } from 'svelte';
  import { createPopupController, listNav } from '$lib/utils/popup';
  import { tooltip } from '$lib/utils/tooltip';
  import Icon from './Icon.svelte';

  interface Props {
    choices: Choice<T>[];
    value?: T;
    fixedLabel?: string;
    onAction?: (value: T) => void;
    onSelect?: (value: T) => void;
    /**
     * Awaited before the menu opens in menu mode (e.g. to lazy-load the
     * choices). Failures don't eat the click: the menu opens regardless.
     */
    onBeforeOpen?: () => void | Promise<void>;
    leadingIcon?: Snippet;
    footer?: Snippet;
    formatLabel?: (choice: Choice<T>) => string;
    title?: string;
    header?: string;
    align?: 'left' | 'right';
    disabled?: boolean;
  }

  let {
    choices,
    value = $bindable(),
    fixedLabel,
    onAction,
    onSelect,
    onBeforeOpen,
    leadingIcon,
    footer,
    formatLabel,
    title,
    header,
    align = 'right',
    disabled = false,
  }: Props = $props();

  let isOpen = $state(false);
  let rootRef: HTMLDivElement | undefined = $state(undefined);
  let dropdownRef: HTMLDivElement | undefined = $state(undefined);
  let dropdownStyle = $state('');

  let current = $derived(value !== undefined ? choices.find((c) => c.value === value) ?? choices[0] : undefined);
  let label = $derived(fixedLabel ?? (current ? (formatLabel ? formatLabel(current) : current.label) : ''));
  let isMenuMode = $derived(fixedLabel !== undefined);

  function toggle() {
    if (disabled) return;
    isOpen = !isOpen;
    if (isOpen) {
      setTimeout(() => {
        const firstItem = rootRef?.querySelector('.dropdown-item') as HTMLElement;
        firstItem?.focus();
      }, 0);
    }
  }

  function pick(v: T) {
    if (!isMenuMode) {
      value = v;
    }
    isOpen = false;
    onSelect?.(v);
    const trigger = rootRef?.querySelector('.main-button') as HTMLElement;
    trigger?.focus({ preventScroll: true });
  }

  let preOpenPending = false;

  async function fire() {
    if (disabled) return;
    if (isMenuMode) {
      if (isOpen) {
        toggle();
        return;
      }
      if (onBeforeOpen && !preOpenPending) {
        preOpenPending = true;
        try {
          await onBeforeOpen();
        } catch (e) {
          console.error("dropdown onBeforeOpen failed:", e);
        } finally {
          preOpenPending = false;
        }
      }
      if (!isOpen) toggle();
      return;
    }
    if (onAction) {
      onAction(value!);
    } else {
      toggle();
    }
  }

  // The controller owns placement, re-place-on-resize and dismissal
  // (bubble-phase outside click + Escape). Escape restores focus to the
  // main button.
  const popupController = createPopupController(
    () => dropdownRef ?? null,
    () => rootRef ?? null,
    {
      align: () => align,
      openDirection: 'down',
      capHeight: true,
      onDismiss: (reason) => {
        if (reason === 'escape' || reason === 'outside') {
          isOpen = false;
          popupController.close();
          if (reason === 'escape') {
            const trigger = rootRef?.querySelector('.main-button') as HTMLElement;
            trigger?.focus({ preventScroll: true });
          }
        }
      },
    },
    { getTrigger: () => (rootRef?.querySelector('.main-button') as HTMLElement) ?? null },
  );

  $effect(() => {
    if (!isOpen) return;
    // Measure after the menu is in the DOM (one settle frame).
    popupController.open();
    return () => {
      popupController.close();
      dropdownStyle = '';
    };
  });

  function handleMenuKeydown(e: KeyboardEvent) {
    if (!isOpen) return;
    const items = Array.from(rootRef?.querySelectorAll('.dropdown-item') ?? []) as HTMLElement[];
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    listNav(e, items, currentIndex);
  }
</script>

<div class="dropdown-button" class:menu-mode={isMenuMode} bind:this={rootRef}>
  <button
    class="main-button"
    onclick={fire}
    use:tooltip={title}
    {title}
    {disabled}
    aria-haspopup="menu"
    aria-expanded={isOpen}
  >
    {#if leadingIcon}
      <span class="icon">
        {@render leadingIcon()}
      </span>
    {/if}
    <span class="label">{label}</span>
  </button>

  {#if !isMenuMode}
    <button
      class="caret-button"
      onclick={toggle}
      disabled={disabled}
      aria-label="More options"
      aria-haspopup="menu"
      aria-expanded={isOpen}
    >
      <Icon name="chevron-down" size={12} class={isOpen ? 'chevron open' : 'chevron'} />
    </button>
  {/if}

  {#if isOpen}
    <div bind:this={dropdownRef} style={dropdownStyle} class="dropdown" class:align-left={align === 'left'} class:align-right={align === 'right'} role="menu" tabindex="0" onkeydown={handleMenuKeydown}>
      {#if header}
        <div class="dropdown-header">{header}</div>
      {/if}
      {#each choices as choice}
        <button
          class="dropdown-item"
          class:active={!isMenuMode && choice.value === value}
          onclick={() => pick(choice.value)}
          role="menuitemradio"
          aria-checked={choice.value === value}
        >
          <span class="item-text">
            <span class="item-label">{choice.label}</span>
            {#if choice.description}
              <span class="item-description">{choice.description}</span>
            {/if}
          </span>
          {#if !isMenuMode && choice.value === value}
            <Icon name="check" size={14} strokeWidth={2.5} />
          {/if}
        </button>
      {/each}
      {#if footer}
        <div class="dropdown-footer">
          {@render footer()}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .dropdown-button {
    position: relative;
    display: flex;
    align-items: stretch;
  }

  .main-button {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border: none;
    background: var(--bg-tertiary);
    color: var(--text-secondary);
    border-radius: var(--radius-sm) 0 0 var(--radius-sm);
    cursor: pointer;
    font-size: 13px;
    font-family: inherit;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
  }

  .main-button:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .main-button:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .menu-mode .main-button {
    border-radius: var(--radius-sm);
  }

  .caret-button {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 6px 6px;
    border: none;
    border-left: 1px solid var(--border);
    background: var(--bg-tertiary);
    color: var(--text-secondary);
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
    cursor: pointer;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
  }

  .caret-button:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .caret-button:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .icon {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 220px;
  }

  .dropdown-button .label {
    display: none;
  }

  @media (min-width: 640px) {
    .dropdown-button .label {
      display: inline;
    }
  }

  /* The chevron renders inside <Icon>, so its class lands outside this
     component's scope hash — target it globally. */
  .caret-button :global(.chevron) {
    transition: transform 150ms ease-in-out;
  }

  .caret-button :global(.chevron.open) {
    transform: rotate(180deg);
  }

  .dropdown {
    animation: fade-in 100ms ease-out;
    position: absolute;
    top: 100%;
    margin-top: 4px;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 4px;
    min-width: 240px;
    max-width: 320px;
    /* Never taller than the space below the toolbar (opens downward), so the
       menu scrolls instead of running off-screen at high zoom. */
    max-height: min(400px, calc(100vh - 96px));
    overflow-y: auto;
    /* Reserve the scrollbar's strip so scrolling never covers the items. */
    scrollbar-gutter: stable;
    z-index: var(--z-dropdown);
    box-shadow: var(--shadow-md);
  }

  .dropdown.align-right {
    right: 0;
  }

  .dropdown.align-left {
    left: 0;
  }

  .dropdown-header {
    padding: 8px 12px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  /* Sticky so the footer (e.g. "Show export confirmation") stays reachable
     while the menu scrolls; bleeds over the .dropdown padding to mask
     scrolled items. */
  .dropdown-footer {
    position: sticky;
    bottom: -4px;
    margin: 0 -4px -4px;
    padding: 12px 16px;
    border-top: 1px solid var(--border);
    background: var(--bg-secondary);
    font-size: 12px;
    color: var(--text-secondary);
  }

  .dropdown-footer :global(label) {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  .dropdown-footer :global(input[type="checkbox"]) {
    cursor: pointer;
  }

  .dropdown-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    padding: 5px 12px;
    border: none;
    background: transparent;
    color: var(--text-primary);
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-size: 13px;
    font-family: inherit;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
    text-align: left;
  }

  .dropdown-item:hover {
    background: var(--bg-hover);
  }

  .dropdown-item.active {
    background: var(--accent-tint);
    color: var(--accent);
  }

  .item-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .item-label {
    font-weight: 500;
  }

  .item-description {
    font-size: 11px;
    line-height: 1.4;
    color: var(--text-muted);
  }

  .dropdown-item.active .item-description {
    color: var(--accent);
    opacity: 0.8;
  }
</style>
