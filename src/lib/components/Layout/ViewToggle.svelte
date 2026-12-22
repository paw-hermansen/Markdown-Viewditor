<script lang="ts">
  import type { ViewMode } from '$lib/types';
  import { tooltip } from '$lib/utils/tooltip';
  import { listNav } from '$lib/utils/popup';
  import Icon, { type IconName } from '../Icon.svelte';

  interface Props {
    viewMode: ViewMode;
    onchange: (mode: ViewMode) => void;
  }

  let { viewMode, onchange }: Props = $props();

  let root: HTMLDivElement;

  const modes: { value: ViewMode; label: string; icon: IconName }[] = [
    { value: 'editor', label: 'Edit', icon: 'edit-3' },
    { value: 'split', label: 'Split', icon: 'columns' },
    { value: 'viewer', label: 'View', icon: 'eye' },
  ];

  function handleKeydown(e: KeyboardEvent) {
    // Radio-group nav: the arrows move AND activate. Scoped to this toggle
    // (not a document-wide selector), so instances never fight.
    const items = Array.from(root.querySelectorAll<HTMLElement>('button'));
    listNav(e, items, items.indexOf(document.activeElement as HTMLElement), {
      axis: 'both',
      activate: true,
      homeEnd: false,
      enterSpace: false,
    });
  }
</script>

<div class="view-toggle" role="radiogroup" aria-label="View mode" tabindex="0" bind:this={root} onkeydown={handleKeydown}>
  {#each modes as mode}
    <button
      role="radio"
      tabindex="-1"
      aria-checked={viewMode === mode.value}
      class:active={viewMode === mode.value}
      onclick={() => onchange(mode.value)}
      use:tooltip
      title={mode.label}
    >
      <span class="icon"><Icon name={mode.icon} size={14} /></span>
      <span class="label">{mode.label}</span>
    </button>
  {/each}
</div>

<style>
  .view-toggle {
    display: flex;
    gap: 4px;
    background: var(--bg-tertiary);
    padding: 4px;
    border-radius: var(--radius-md);
  }

  button {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border: none;
    background: transparent;
    color: var(--text-secondary);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
    font-size: 13px;
  }

  button.active {
    background: var(--accent-strong);
    color: white;
  }

  button:hover:not(.active) {
    background: var(--bg-hover);
  }

  .icon {
    font-size: 14px;
  }

  @media (max-width: 640px) {
    .label {
      display: none;
    }

    button {
      padding: 6px 8px;
    }
  }
</style>
