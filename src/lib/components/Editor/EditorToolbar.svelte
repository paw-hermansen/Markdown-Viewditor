<script lang="ts">
  import { commandTitle } from '$lib/commands/registry.svelte';
  import { tooltip } from '$lib/utils/tooltip';
  import Icon, { type IconName } from '../Icon.svelte';

  let { onFormat }: { onFormat: (format: string) => void } = $props();

  // Character-format letterforms stay typographic (B/I/S/M/H are the
  // editor convention); structure/insert actions use Feather-style icons.
  const formats: { id: string; label?: string; icon?: IconName; cls: string }[] = [
    { id: 'bold', label: 'B', cls: 'icon-bold' },
    { id: 'italic', label: 'I', cls: 'icon-italic' },
    { id: 'strikethrough', label: 'S', cls: 'icon-strikethrough' },
    { id: 'highlight', label: 'M', cls: 'icon-highlight' },
    { id: 'heading', label: 'H', cls: 'icon-heading' },
    { id: 'link', icon: 'link', cls: '' },
    { id: 'image', icon: 'image', cls: '' },
    { id: 'code', icon: 'code', cls: '' },
    { id: 'bullet', icon: 'list', cls: '' },
    { id: 'numbered', icon: 'list-ordered', cls: '' },
    { id: 'task', icon: 'check-square', cls: '' },
    { id: 'quote', icon: 'quote', cls: '' },
    { id: 'hr', icon: 'minus', cls: '' }
  ];

  function handleToolbarKeydown(e: KeyboardEvent) {
    const buttons = Array.from(document.querySelectorAll('.editor-toolbar .toolbar-btn')) as HTMLElement[];
    const currentIndex = buttons.indexOf(document.activeElement as HTMLElement);

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (currentIndex + 1) % buttons.length;
      buttons[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (currentIndex - 1 + buttons.length) % buttons.length;
      buttons[prev]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      buttons[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      buttons[buttons.length - 1]?.focus();
    }
  }
</script>

<div class="editor-toolbar" role="toolbar" aria-label="Formatting" tabindex="0" onkeydown={handleToolbarKeydown}>
  {#each formats as format}
    <button
      class="toolbar-btn {format.cls}"
      tabindex="-1"
      use:tooltip
      title={commandTitle(`edit.${format.id}`)}
      aria-label={commandTitle(`edit.${format.id}`)}
      onmousedown={(e) => { e.preventDefault(); }}
      onclick={() => onFormat(format.id)}
    >
      {#if format.icon}
        <Icon name={format.icon} size={16} />
      {:else}
        {format.label}
      {/if}
    </button>
  {/each}
</div>

<style>
  .editor-toolbar {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px 8px;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
    overflow-y: hidden;
  }

  .toolbar-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    min-height: 32px;
    padding: 0 4px;
    border: none;
    background: transparent;
    color: var(--text-secondary);
    border-radius: var(--radius-xs);
    cursor: pointer;
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
  }

  .toolbar-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .toolbar-btn:active {
    background: var(--accent-strong);
    color: white;
  }

  .icon-bold {
    font-weight: 800;
  }

  .icon-italic {
    font-style: italic;
    font-weight: 500;
  }

  .icon-strikethrough {
    text-decoration: line-through;
    text-decoration-thickness: 2px;
  }

  .icon-highlight {
    background: linear-gradient(to top, var(--toolbar-highlight) 40%, transparent 40%);
    padding: 0 3px;
    border-radius: var(--radius-2xs);
  }

  .icon-heading {
    font-weight: 700;
    font-size: 15px;
  }

  .icon-code {
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: -0.5px;
  }
</style>
