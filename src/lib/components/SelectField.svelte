<script module lang="ts">
  let uid = 0;
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { createPopupController } from '$lib/utils/popup';
  import Icon from '$lib/components/Icon.svelte';

  interface Choice {
    value: string;
    label: string;
  }

  interface Props {
    value: string;
    choices: Choice[];
    label: string;
    id?: string;
    disabled?: boolean;
    onSelect: (value: string) => void;
  }

  let { value, choices, label, id, disabled = false, onSelect }: Props = $props();

  const generatedId = `select-field-${++uid}`;

  let open = $state(false);
  let rootEl: HTMLDivElement | undefined = $state(undefined);
  let triggerEl: HTMLButtonElement | undefined = $state(undefined);
  let popupEl: HTMLDivElement | undefined = $state(undefined);
  let activeIndex = $state(0);
  let popupStyle = $state('');

  let triggerId = $derived(id ?? generatedId);
  let listboxId = $derived(`${triggerId}-listbox`);
  let currentLabel = $derived(choices.find((c) => c.value === value)?.label ?? value);

  function optionEls(): HTMLButtonElement[] {
    return Array.from(rootEl?.querySelectorAll('.option') ?? []) as HTMLButtonElement[];
  }

  function focusOption(index: number) {
    optionEls()[index]?.focus();
  }

  // Fixed-position popup: viewport-clipped, top-based, hand-rolled flip.
  const popupController = createPopupController(
    () => popupEl ?? null,
    () => rootEl ?? null,
    {
      position: 'fixed',
      clip: 'viewport',
      align: 'left',
      openDirection: 'flip',
      gap: 4,
      capHeight: true,
      minWidth: 120,
      onScroll: 'dismiss',
      onResize: 'dismiss',
      onDismiss: (reason) => {
        if (reason === 'escape') {
          close(true);
        } else {
          close(false);
        }
      },
    },
    { getTrigger: () => triggerEl ?? null },
  );

  function openMenu() {
    if (disabled) return;
    const selected = choices.findIndex((c) => c.value === value);
    activeIndex = selected >= 0 ? selected : 0;
    open = true;
  }

  function close(restoreFocus: boolean) {
    open = false;
    if (restoreFocus) triggerEl?.focus({ preventScroll: true });
  }

  function toggle() {
    if (open) {
      close(true);
    } else {
      openMenu();
    }
  }

  function pick(v: string) {
    if (!open) return;
    onSelect(v);
    close(true);
  }

  function onKeydown(e: KeyboardEvent) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    const n = choices.length;
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        close(true);
        break;
      case 'Tab':
        close(true);
        break;
      case 'ArrowDown':
        e.preventDefault();
        activeIndex = (activeIndex + 1) % n;
        focusOption(activeIndex);
        break;
      case 'ArrowUp':
        e.preventDefault();
        activeIndex = (activeIndex - 1 + n) % n;
        focusOption(activeIndex);
        break;
      case 'Home':
        e.preventDefault();
        activeIndex = 0;
        focusOption(0);
        break;
      case 'End':
        e.preventDefault();
        activeIndex = n - 1;
        focusOption(activeIndex);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (n > 0) pick(choices[activeIndex].value);
        break;
    }
  }

  $effect(() => {
    if (!open) return;
    untrack(() => {
      popupController.open();
      popupController.place();
      focusOption(activeIndex);
    });
    return () => {
      popupController.close();
    };
  });
</script>

<div class="select-field" bind:this={rootEl}>
  <button
    type="button"
    class="trigger"
    id={triggerId}
    bind:this={triggerEl}
    {disabled}
    aria-label={label}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={open ? listboxId : undefined}
    onclick={toggle}
    onkeydown={onKeydown}
  >
    <span class="value">{currentLabel}</span>
    <Icon name="chevron-down" size={12} class={open ? 'chevron open' : 'chevron'} />
  </button>

  {#if open}
    <div
      bind:this={popupEl}
      class="popup"
      style={popupStyle}
      role="listbox"
      id={listboxId}
      aria-label={label}
      tabindex="-1"
      onkeydown={onKeydown}
    >
      {#each choices as choice, i (choice.value)}
        <button
          type="button"
          class="option"
          class:selected={choice.value === value}
          role="option"
          aria-selected={choice.value === value}
          tabindex="-1"
          onclick={() => pick(choice.value)}
          onmouseenter={() => {
            activeIndex = i;
            focusOption(i);
          }}
        >
          <span class="option-label">{choice.label}</span>
          {#if choice.value === value}
            <Icon name="check" size={14} strokeWidth={2.5} />
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .select-field {
    position: relative;
    display: inline-flex;
  }

  .trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-xs);
    padding: 3px 6px;
    font-size: 12px;
    font-family: inherit;
    color: var(--text-primary);
    cursor: pointer;
    transition: background 150ms ease-in-out;
  }

  .trigger:hover:not(:disabled) {
    background: var(--bg-hover);
  }

  .trigger:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .value {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The chevron renders inside <Icon>, so its class lands outside this
     component's scope hash — target it globally. */
  .trigger :global(.chevron) {
    flex-shrink: 0;
    color: var(--text-secondary);
    transition: transform 150ms ease-in-out;
  }

  .trigger :global(.chevron.open) {
    transform: rotate(180deg);
  }

  .popup {
    animation: fade-in 100ms ease-out;
    position: fixed;
    z-index: var(--z-dropdown);
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 4px;
    /* Viewport-relative so the list scrolls within the screen at high zoom. */
    max-height: min(200px, 30vh);
    overflow-y: auto;
    /* Reserve the scrollbar's strip so scrolling never covers the options. */
    scrollbar-gutter: stable;
    box-shadow: var(--shadow-md);
  }

  .option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 4px 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-primary);
    font-size: 12px;
    font-family: inherit;
    text-align: left;
    cursor: pointer;
    transition: background 150ms ease-in-out;
  }

  .option:hover,
  .option:focus {
    background: var(--bg-hover);
  }

  .option.selected {
    background: var(--accent-tint);
    font-weight: 600;
    color: var(--accent);
  }

  .option-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
