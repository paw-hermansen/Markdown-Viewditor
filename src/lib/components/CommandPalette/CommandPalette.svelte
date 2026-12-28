<script lang="ts">
  import { untrack } from "svelte";
  import {
    listCommands,
    formatShortcut,
    runCommand,
    type Command,
  } from "$lib/commands/registry.svelte";
  import { groupCommands, searchCommands } from "$lib/commands/palette-order";
  import Icon from "$lib/components/Icon.svelte";
  import { ensureExporters } from "$lib/export/registry.svelte";
  import { focusTrap } from "$lib/utils/focus-trap";
  import { popup } from "$lib/utils/popup";

  interface Props {
    open: boolean;
    onClose: () => void;
  }

  interface PaletteEntry {
    command: Command;
    enabled: boolean;
  }

  interface PaletteSection {
    category: Command["category"];
    entries: PaletteEntry[];
  }

  let { open, onClose }: Props = $props();

  let searchQuery = $state("");
  let selectedId = $state<string | null>(null);
  let searchInput = $state<HTMLInputElement | undefined>();
  let commandsList = $state<HTMLDivElement | undefined>();

  const commands = $derived(listCommands());
  const hasQuery = $derived(searchQuery.trim().length > 0);

  function isEnabled(cmd: Command): boolean {
    return cmd.enabled ? cmd.enabled() : true;
  }

  function toEntry(cmd: Command): PaletteEntry {
    return { command: cmd, enabled: isEnabled(cmd) };
  }

  function buildEntries(query: string): PaletteEntry[] {
    const list = query.trim()
      ? searchCommands(commands, query)
      : groupCommands(commands).flatMap((section) => section.commands);
    return list.map(toEntry);
  }

  function firstEnabledId(entries: PaletteEntry[]): string | null {
    return entries.find((entry) => entry.enabled)?.command.id ?? null;
  }

  const visibleSections = $derived.by((): PaletteSection[] => {
    if (hasQuery) return [];
    return groupCommands(commands).map((section) => ({
      category: section.category,
      entries: section.commands.map(toEntry),
    }));
  });

  const visibleEntries = $derived.by((): PaletteEntry[] => {
    if (hasQuery) {
      return searchCommands(commands, searchQuery).map(toEntry);
    }
    return visibleSections.flatMap((section) => section.entries);
  });

  $effect(() => {
    if (open) {
      searchQuery = "";
      selectedId = untrack(() => firstEnabledId(buildEntries("")));
      // The exporters load lazily on first use; warm them on open so the
      // export commands can register while the palette is up (the command
      // list picks them up reactively).
      void ensureExporters();
      setTimeout(() => searchInput?.focus({ preventScroll: true }), 0);
    }
  });

  // Keep the selection on the same command when the list changes underneath
  // it (e.g. export commands arriving after open) or when it becomes
  // disabled. Falls back to the next enabled row at/after the old position,
  // then the previous one, then nothing.
  let lastEntries: PaletteEntry[] = [];

  $effect(() => {
    const entries = visibleEntries;
    const currentId = untrack(() => selectedId);
    const current = entries.find((entry) => entry.command.id === currentId);
    if (current?.enabled) {
      lastEntries = entries;
      return;
    }

    const oldIndex = lastEntries.findIndex(
      (entry) => entry.command.id === currentId,
    );
    const start = oldIndex >= 0 ? Math.min(oldIndex, entries.length - 1) : 0;
    let next: PaletteEntry | undefined;
    for (let i = start; i < entries.length; i++) {
      if (entries[i].enabled) {
        next = entries[i];
        break;
      }
    }
    if (!next) {
      for (let i = start - 1; i >= 0; i--) {
        if (entries[i].enabled) {
          next = entries[i];
          break;
        }
      }
    }
    selectedId = next?.command.id ?? null;
    lastEntries = entries;
  });

  $effect(() => {
    void selectedId;
    const selected = commandsList?.querySelector(".selected");
    selected?.scrollIntoView({ block: "nearest" });
  });

  function moveSelection(step: 1 | -1) {
    const enabled = visibleEntries.filter((entry) => entry.enabled);
    if (enabled.length === 0) {
      selectedId = null;
      return;
    }
    const index = enabled.findIndex((entry) => entry.command.id === selectedId);
    const nextIndex =
      index === -1
        ? step > 0
          ? 0
          : enabled.length - 1
        : (index + step + enabled.length) % enabled.length;
    selectedId = enabled[nextIndex].command.id;
  }

  function handleQueryInput(value: string) {
    searchQuery = value;
    selectedId = firstEnabledId(buildEntries(value));
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveSelection(1);
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      moveSelection(-1);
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
  function activate(entry: PaletteEntry) {
    if (!entry.enabled) return;
    void runCommand(entry.command.id);
    onClose();
  }

  function executeSelected() {
    const selected = visibleEntries.find(
      (entry) => entry.command.id === selectedId,
    );
    if (selected) {
      activate(selected);
    }
  }
</script>

{#snippet commandOption(entry: PaletteEntry)}
  {@const command = entry.command}
  <button
    class="command-item"
    class:selected={selectedId === command.id}
    class:disabled={!entry.enabled}
    role="option"
    aria-selected={selectedId === command.id}
    aria-disabled={!entry.enabled}
    onclick={() => activate(entry)}
    onmousedown={(e) => e.preventDefault()}
    onmouseenter={() => {
      if (entry.enabled) selectedId = command.id;
    }}
  >
    <span class="command-label">{command.title}</span>
    <span class="command-meta">
      {#if hasQuery}
        <span class="command-category">{command.category}</span>
      {/if}
      {#if command.shortcut}
        <span class="command-shortcut">{formatShortcut(command.shortcut)}</span>
      {/if}
    </span>
  </button>
{/snippet}

{#if open}
  <div class="overlay">
    <div
      class="palette"
      role="dialog"
      aria-label="Command palette"
      aria-modal="true"
      use:focusTrap={{ onEscape: onClose, initialFocus: searchInput }}
      use:popup={{
        place: false,
        onDismiss: (reason) => {
          if (reason === "outside" || reason === "escape") onClose();
        },
      }}
    >
      <div class="search-container">
        <Icon name="search" size={16} class="search-icon" />
        <input
          bind:this={searchInput}
          value={searchQuery}
          oninput={(e) => handleQueryInput(e.currentTarget.value)}
          onkeydown={handleKeydown}
          type="text"
          class="search-input"
          placeholder="Type a command..."
          spellcheck="false"
          aria-label="Search commands"
        />
        <span class="shortcut-hint">Esc to close</span>
      </div>
      <div
        class="commands-list"
        bind:this={commandsList}
        role="listbox"
        aria-label="Commands"
      >
        {#if hasQuery}
          {#each visibleEntries as entry (entry.command.id)}
            {@render commandOption(entry)}
          {/each}
        {:else}
          {#each visibleSections as section (section.category)}
            <div
              class="command-group"
              role="group"
              aria-labelledby={`palette-group-${section.category}`}
            >
              <div
                class="command-group-header"
                id={`palette-group-${section.category}`}
                role="presentation"
              >
                {section.category}
              </div>
              {#each section.entries as entry (entry.command.id)}
                {@render commandOption(entry)}
              {/each}
            </div>
          {/each}
        {/if}
        {#if visibleEntries.length === 0}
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

  .command-item.disabled {
    color: var(--text-muted);
    opacity: 0.55;
    cursor: default;
  }

  .command-item.disabled:hover {
    background: transparent;
  }

  .command-group + .command-group {
    margin-top: 4px;
  }

  .command-group-header {
    padding: 6px 12px 4px;
    font-size: 11px;
    font-weight: var(--weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
    user-select: none;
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
