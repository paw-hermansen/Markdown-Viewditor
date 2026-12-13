<script lang="ts">
  import {
    listCommands,
    formatShortcut,
    runCommand,
    type Command,
  } from "$lib/commands/registry.svelte";
  import Icon from "$lib/components/Icon.svelte";
  import { ensureExporters } from "$lib/export/registry.svelte";
  import { focusTrap } from "$lib/utils/focus-trap";
  import { popup } from "$lib/utils/popup";

  interface Props {
    open: boolean;
    onClose: () => void;
  }

  let { open, onClose }: Props = $props();

  let searchQuery = $state("");
  let selectedIndex = $state(0);
  let searchInput = $state<HTMLInputElement | undefined>();
  let commandsList = $state<HTMLDivElement | undefined>();

  const commands = $derived(listCommands());

  let filteredCommands = $derived.by(() => {
    if (!searchQuery.trim()) return commands;
    const query = searchQuery.toLowerCase();
    const labelMatches: (typeof commands)[number][] = [];
    const categoryMatches: (typeof commands)[number][] = [];
    for (const cmd of commands) {
      const matchesLabel = cmd.title.toLowerCase().includes(query);
      const matchesCategory = cmd.category.toLowerCase().includes(query);
      if (matchesLabel) {
        labelMatches.push(cmd);
      } else if (matchesCategory) {
        categoryMatches.push(cmd);
      }
    }
    return [...labelMatches, ...categoryMatches];
  });

  $effect(() => {
    if (open) {
      searchQuery = "";
      selectedIndex = 0;
      // The exporters load lazily on first use; warm them on open so the
      // export commands can register while the palette is up (the command
      // list picks them up reactively).
      void ensureExporters();
      setTimeout(() => searchInput?.focus({ preventScroll: true }), 0);
    }
  });

  $effect(() => {
    void filteredCommands.length;
    if (selectedIndex >= filteredCommands.length) {
      selectedIndex = Math.max(0, filteredCommands.length - 1);
    }
  });

  $effect(() => {
    void selectedIndex;
    const selected = commandsList?.querySelector(".selected");
    selected?.scrollIntoView({ block: "nearest" });
  });

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectedIndex = (selectedIndex + 1) % filteredCommands.length;
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      selectedIndex = (selectedIndex - 1 + filteredCommands.length) % filteredCommands.length;
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      executeSelected();
      return;
    }
  }

  /**
   * Shared command activation for Enter and click. Fire-and-forget: a
   * command's promise may only settle when a dialog it opens is dismissed
   * (e.g. the export confirm dialog), and awaiting it would keep the palette
   * mounted above that dialog. Run first, close second: the "Command Palette"
   * toggle command flips its own state and must win over the close.
   */
  function activate(cmd: Command) {
    void runCommand(cmd.id);
    onClose();
  }

  function executeSelected() {
    const cmd = filteredCommands[selectedIndex];
    if (cmd) {
      activate(cmd);
    }
  }

</script>

{#if open}
  <div class="overlay">
    <div class="palette" role="dialog" aria-label="Command palette" aria-modal="true" use:focusTrap={{ onEscape: onClose, initialFocus: searchInput }} use:popup={{ place: false, onDismiss: (reason) => { if (reason === "outside" || reason === "escape") onClose(); } }}>
      <div class="search-container">
        <Icon name="search" size={16} class="search-icon" />
        <input
          bind:this={searchInput}
          bind:value={searchQuery}
          onkeydown={handleKeydown}
          type="text"
          class="search-input"
          placeholder="Type a command..."
          spellcheck="false"
          aria-label="Search commands"
        />
        <span class="shortcut-hint">Esc to close</span>
      </div>
      <div class="commands-list" bind:this={commandsList} role="listbox" aria-label="Commands">
        {#each filteredCommands as command, i}
          <button
            class="command-item"
            class:selected={i === selectedIndex}
            role="option"
            aria-selected={i === selectedIndex}
            onclick={() => activate(command)}
            onmouseenter={() => selectedIndex = i}
          >
            <span class="command-label">{command.title}</span>
            <span class="command-meta">
              <span class="command-category">{command.category}</span>
              {#if command.shortcut}
                <span class="command-shortcut">{formatShortcut(command.shortcut)}</span>
              {/if}
            </span>
          </button>
        {/each}
        {#if filteredCommands.length === 0}
          <div class="no-results">No matching commands</div>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 15vh;
    z-index: var(--z-palette);
    animation: fade-in 120ms ease-out;
  }

  .palette {
    animation: slide-up 120ms ease-out;
    width: 480px;
    max-width: 90vw;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-xl);
    overflow: hidden;
  }

  .search-container {
    display: flex;
    align-items: center;
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    gap: 10px;
  }

  /* The icon renders inside <Icon>, so its class lands outside this
     component's scope hash — target it globally. */
  .search-container :global(.search-icon) {
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .search-input {
    flex: 1;
    background: transparent;
    border: none;
    color: var(--text-primary);
    font-size: 15px;
    font-family: inherit;
  }

  .search-input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .search-input::placeholder {
    color: var(--text-muted);
  }

  .shortcut-hint {
    font-size: 11px;
    color: var(--text-muted);
    background: var(--bg-tertiary);
    padding: 2px 6px;
    border-radius: var(--radius-xs);
    flex-shrink: 0;
  }

  .commands-list {
    /* Never taller than the space below the search box, so the list scrolls
       within the screen at high zoom. */
    max-height: min(320px, calc(100vh - 180px));
    overflow-y: auto;
    padding: 4px;
  }

  .command-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 8px 12px;
    border: none;
    background: transparent;
    color: var(--text-primary);
    border-radius: var(--radius-sm);
    cursor: pointer;
    text-align: left;
    font-family: inherit;
    font-size: 14px;
    gap: 12px;
    transition: background 150ms ease-in-out;
  }

  .command-item:hover {
    background: var(--bg-hover);
  }

  .command-item.selected {
    background: var(--accent-tint);
    color: var(--accent);
  }

  .command-label {
    flex: 1;
    min-width: 0;
  }

  .command-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .command-category {
    font-size: 11px;
    color: var(--text-muted);
    background: var(--bg-tertiary);
    padding: 2px 6px;
    border-radius: var(--radius-xs);
  }

  .command-shortcut {
    font-size: 11px;
    color: var(--text-muted);
    background: var(--bg-tertiary);
    padding: 2px 6px;
    border-radius: var(--radius-xs);
    font-family: var(--font-mono);
  }

  .no-results {
    padding: 16px;
    text-align: center;
    color: var(--text-muted);
    font-size: 14px;
  }

  .commands-list::-webkit-scrollbar {
    width: 6px;
  }

  .commands-list::-webkit-scrollbar-track {
    background: transparent;
  }

  .commands-list::-webkit-scrollbar-thumb {
    background: var(--scrollbar-thumb);
    border-radius: var(--radius-full);
  }

  .commands-list::-webkit-scrollbar-thumb:hover {
    background: var(--scrollbar-thumb-hover);
  }
</style>
