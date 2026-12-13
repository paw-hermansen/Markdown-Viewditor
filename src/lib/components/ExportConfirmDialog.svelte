<script lang="ts">
  import {
    exportConfirmState,
    resolveExportConfirm,
  } from '$lib/stores/export-confirm-dialog.svelte';
  import { exportConfirmSettingLabel } from '$lib/stores/settings.svelte';
  import { THEME_OPTION_IDS } from '$lib/export/option-ids';
  import { usesNeutralStyle } from '$lib/export/output-style';
  import type { OptionGroup } from '$lib/export/types';
  import { getThemeById } from '$lib/utils/themes';
  import { focusTrap } from '$lib/utils/focus-trap';
  import Icon from '$lib/components/Icon.svelte';
  import SelectField from '$lib/components/SelectField.svelte';

  /** Working copy of the option values — mutated as the user toggles. */
  let currentOptions = $state<Record<string, unknown>>({});
  /** Static option-group definitions, frozen at dialog open time. */
  let optionGroups = $state<OptionGroup[]>([]);
  /** Action button — bound to the dialog so the focus trap can land on it. */
  let confirmButton: HTMLButtonElement | undefined = $state(undefined);

  /**
   * The name of the neutral theme — straight from the theme registry so
   * it can never drift from the theme selector's spelling.
   */
  const NEUTRAL_THEME_LABEL =
    getThemeById('printer-friendly')?.label ?? 'Printer Friendly / Neutral';

  /** The id of the Theme control in this dialog — one per context (`typst-pdf.style` for Export PDF, `print.style` for Print) — or null when the exporter has no Theme option. */
  let themeOptionId = $derived(
    THEME_OPTION_IDS.find((id) =>
      optionGroups.some((g) => g.options.some((o) => o.id === id)),
    ) ?? null,
  );

  /**
   * Whether this output will use the neutral theme: the Theme option's
   * live resolution (its dark-background policy), or — without the
   * option — the exporter's fixed rule (`themeKind`).
   */
  let outputUsesNeutral = $derived(
    themeOptionId
      ? usesNeutralStyle(
          currentOptions[themeOptionId],
          Boolean(exportConfirmState.current?.darkBackground),
        )
      : exportConfirmState.current?.themeKind === 'neutral',
  );

  /** The theme this output will actually use — updates with the select. */
  let outputThemeName = $derived(
    outputUsesNeutral
      ? NEUTRAL_THEME_LABEL
      : (exportConfirmState.current?.themeLabel ?? ''),
  );

  function disabledFor(group: OptionGroup): boolean {
    return group.options.every((opt) => {
      if (!opt.disabledWhen) return false;
      return opt.disabledWhen(currentOptions);
    });
  }

  function setOption(id: string, value: unknown) {
    currentOptions = { ...currentOptions, [id]: value };
  }

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) {
      resolveExportConfirm({ confirmed: false });
    }
  }

  function handleCancel() {
    resolveExportConfirm({ confirmed: false });
  }

  function handleConfirm() {
    resolveExportConfirm({
      confirmed: true,
      options: { ...currentOptions },
    });
  }

  // Reset state when dialog opens.
  $effect(() => {
    const req = exportConfirmState.current;
    if (req) {
      currentOptions = { ...req.currentOptions };
      optionGroups = req.optionGroups;
    }
  });
</script>

{#if exportConfirmState.current}
  {@const req = exportConfirmState.current}
  <div class="backdrop" role="presentation" onclick={handleBackdropClick}>
    <div
      class="dialog"
      role="alertdialog"
      aria-modal="true"
      aria-label={req.title}
      aria-describedby="export-confirm-message"
      tabindex="-1"
      use:focusTrap={{
        initialFocus: confirmButton,
        onEscape: () => resolveExportConfirm({ confirmed: false }),
      }}
    >
      <div class="icon-row">
        <span class="icon" aria-hidden="true"><Icon name="info" size={20} /></span>
        <h2 class="title">{req.title}</h2>
      </div>

      <!-- The theme this output will actually use — re-derived live when
           the Theme option below changes. -->
      <p id="export-confirm-message" class="theme-line">
        Output theme: <strong>{outputThemeName}</strong>
      </p>

      <!-- Dark-background ink warning: only when the resolved output
           would carry the dark background to paper. -->
      {#if req.darkBackground && !outputUsesNeutral}
        <p class="ink-warning">
          <span class="ink-warning-icon" aria-hidden="true"><Icon name="alert-triangle" size={14} /></span>
          <span>Dark background — prints dark and uses a lot of ink.</span>
        </p>
      {/if}

      <!-- Options -->
      {#if optionGroups.length > 0}
        <div class="options">
          <h3 class="options-heading">Options</h3>
          {#each optionGroups as group (group.id)}
            <fieldset class="option-group" disabled={disabledFor(group)}>
              <legend class="option-group-label">{group.label}</legend>
              {#each group.options as opt (opt.id)}
                <div class="option-row">
                  {#if opt.kind === 'toggle'}
                    <label class="option-control toggle-row">
                      <input
                        type="checkbox"
                        checked={!!currentOptions[opt.id]}
                        onchange={(e) =>
                          setOption(opt.id, (e.currentTarget as HTMLInputElement).checked)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  {:else if opt.kind === 'select'}
                    <div class="option-control select-row">
                      <label class="select-label" for={`export-opt-${opt.id}`}>{opt.label}</label>
                      <SelectField
                        id={`export-opt-${opt.id}`}
                        label={opt.label}
                        value={String(currentOptions[opt.id] ?? opt.value)}
                        choices={(opt.choices ?? []).map((c) => ({
                          value: String(c.value),
                          label: c.label,
                        }))}
                        onSelect={(raw) => {
                          const match = opt.choices?.find((c) => String(c.value) === raw);
                          setOption(opt.id, match ? match.value : raw);
                        }}
                      />
                    </div>
                  {/if}
                  {#if opt.hint}
                    <p class="option-hint">{opt.hint}</p>
                  {/if}
                </div>
              {/each}
            </fieldset>
          {/each}
        </div>
      {:else}
        <div class="options options-empty">
          <h3 class="options-heading">Options</h3>
          <p class="options-empty-text">No options for this export.</p>
        </div>
      {/if}

      <p class="setting-hint">
        You can turn this confirmation off with the "{exportConfirmSettingLabel(req.exportOnly)}"
        checkbox in the Export as… menu.
      </p>

      <div class="actions">
        <button class="btn" onclick={handleCancel}>Cancel</button>
        <button
          bind:this={confirmButton}
          class="btn primary"
          onclick={handleConfirm}
        >
          {req.actionLabel}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: var(--z-modal);
    animation: fade-in 120ms ease-out;
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .dialog {
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    max-width: 480px;
    width: 90vw;
    max-height: 90vh;
    overflow-y: auto;
    padding: 20px;
    animation: slide-up 120ms ease-out;
  }

  @keyframes slide-up {
    from {
      transform: translateY(12px);
      opacity: 0;
    }
    to {
      transform: translateY(0);
      opacity: 1;
    }
  }

  .icon-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }

  .icon {
    font-size: 20px;
    line-height: 1;
    color: var(--accent);
  }

  .title {
    font-size: 15px;
    font-weight: 600;
    margin: 0;
  }

  .theme-line {
    font-size: 13px;
    line-height: 1.5;
    color: var(--text-primary);
    margin: 0 0 16px 28px;
  }

  .ink-warning {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-primary);
    margin: 0 0 16px 28px;
    padding: 8px 10px;
    background: var(--bg-tertiary);
    border: 1px solid var(--accent-warning);
    border-radius: var(--radius-sm);
  }

  .ink-warning-icon {
    color: var(--accent-warning);
    flex-shrink: 0;
  }

  .options {
    margin: 16px 0 12px;
    padding: 12px;
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .options-empty {
    padding: 12px 12px 14px;
  }

  .options-heading {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-secondary);
    margin: 0 0 8px 0;
  }

  .options-empty-text {
    font-size: 12px;
    color: var(--text-secondary);
    font-style: italic;
    margin: 0;
  }

  .option-group {
    border: none;
    padding: 0;
    margin: 0 0 10px 0;
    min-width: 0;
  }

  .option-group:last-child {
    margin-bottom: 0;
  }

  .option-group-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
    margin-bottom: 4px;
    padding: 0;
  }

  .option-row {
    margin-bottom: 4px;
  }

  .option-control {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-primary);
    cursor: pointer;
  }

  .select-row {
    flex-wrap: wrap;
  }

  .select-label {
    flex: 1;
    cursor: pointer;
  }

  .option-group:disabled {
    opacity: 0.5;
  }

  .option-group:disabled .option-control {
    cursor: not-allowed;
  }

  .option-hint {
    font-size: 11px;
    line-height: 1.4;
    color: var(--text-secondary);
    margin: 2px 0 0 24px;
  }

  .setting-hint {
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-secondary);
    margin: 16px 0 12px 0;
    font-style: italic;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }

  .btn {
    padding: 7px 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    font-size: 13px;
    cursor: pointer;
    transition: all 150ms ease-in-out;
    min-width: 72px;
  }

  .btn:hover:not(:disabled) {
    background: var(--bg-hover);
  }

  .btn.primary {
    background: var(--accent);
    color: #fff;
    border-color: var(--accent);
  }

  .btn.primary:hover:not(:disabled) {
    background: var(--accent);
    border-color: var(--accent);
    opacity: 0.85;
  }
</style>