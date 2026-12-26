<script lang="ts">
  import ThemeSelector from './ThemeSelector.svelte';
  import PrettySymbolsSelector from './PrettySymbolsSelector.svelte';
  import DropdownButton from '$lib/components/DropdownButton.svelte';
  import { getThemeLabel } from '$lib/utils/themes';
  import { viewerState } from '$lib/stores/viewer.svelte';
  import { settingsState, updateSetting, exportConfirmSettingLabel } from '$lib/stores/settings.svelte';
  import { modLabel } from '$lib/utils/keyboard';
  import { listExporters, ensureExporters } from '$lib/export/registry.svelte';
  import { tooltip } from '$lib/utils/tooltip';
  import Icon from '$lib/components/Icon.svelte';

  interface Props {
    onPrint?: () => void;
    onExport?: (id: string) => void;
  }

  let { onPrint, onExport }: Props = $props();

  const confirmSettingLabel = exportConfirmSettingLabel(false);

  const themeLabel = $derived(getThemeLabel(viewerState.theme));

  // Sorted alphabetically by label (fresh array — never mutates the registry).
  const exportChoices = $derived(
    listExporters()
      .map((e) => ({ value: e.id, label: e.label, description: e.description }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  function handleExportAction(id: string) {
    onExport?.(id);
  }
</script>

<div class="viewer-toolbar">
  <div class="toolbar-right">
    {#if onExport && exportChoices.length === 1}
      <button
        class="toolbar-button"
        onclick={() => handleExportAction(exportChoices[0].value)}
        use:tooltip
        title={exportChoices[0].label}
        aria-label={exportChoices[0].label}
      >
        <Icon name="download" size={14} />
        <span>{exportChoices[0].label}</span>
      </button>
    {:else if onExport}
      <!-- The exporters load lazily on first use (ensureExporters), so the
           trigger renders even while the list is still empty: hovering warms
           the chunks, and opening the menu awaits the load. -->
      <div role="presentation" onpointerenter={() => void ensureExporters()}>
        <DropdownButton
          choices={exportChoices}
          fixedLabel="Export as…"
          onBeforeOpen={ensureExporters}
          onSelect={handleExportAction}
          title="Export document"
          header={themeLabel}
        >
          {#snippet leadingIcon()}
            <Icon name="download" size={14} />
          {/snippet}
          {#snippet footer()}
            <label>
              <input
                type="checkbox"
                checked={!settingsState.exportConfirmDismissed}
                onchange={() => updateSetting('exportConfirmDismissed', !settingsState.exportConfirmDismissed)}
              />
              {confirmSettingLabel}
            </label>
          {/snippet}
        </DropdownButton>
      </div>
    {/if}

    {#if onPrint}
      <button class="toolbar-button" onclick={() => onPrint?.()} use:tooltip title={modLabel('Print (Ctrl+P)')} aria-label="Print">
        <Icon name="printer" size={14} />
        <span>Print</span>
      </button>
    {/if}

    <ThemeSelector />
    <PrettySymbolsSelector />
  </div>
</div>

<style>
  .viewer-toolbar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding: 6px 12px;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border);
    /* min-height so odd zoom rounding can never clip the row (see StatusBar). */
    min-height: 40px;
  }

  .toolbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .toolbar-button {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border: none;
    background: var(--bg-tertiary);
    color: var(--text-secondary);
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-size: 13px;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
  }

  .toolbar-button:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .toolbar-button span {
    display: none;
  }

  @media (min-width: 640px) {
    .toolbar-button span {
      display: inline;
    }
  }
</style>
