<script lang="ts">
  /**
   * App-level Settings dialog. Section-based so future global settings append
   * here.
   */
  import Dialog from '$lib/components/Dialog.svelte';
  import {
    settingsState,
    updateSetting,
    exportConfirmSettingLabel,
  } from '$lib/stores/settings.svelte';
  import type { PrettyMode } from '$lib/types';
  import { modLabel } from '$lib/utils/keyboard';

  interface Props {
    open: boolean;
    onClose: () => void;
  }

  let { open, onClose }: Props = $props();

  const choices: {
    value: PrettyMode;
    label: string;
    description: string;
  }[] = [
    {
      value: 'off',
      label: 'Off',
      description: 'Code shows the source exactly as written',
    },
    {
      value: 'names',
      label: 'Names',
      description: 'Nat → ℕ, Real → ℝ, And → ∧ …',
    },
    {
      value: 'names+operators',
      label: 'Names + operators',
      description: 'Also -> → →, <= → ≤, != → ≠ …',
    },
  ];

  function handleSelect(mode: PrettyMode) {
    updateSetting('prettySymbols', mode);
  }

  function handleToggleWordWrap(checked: boolean) {
    updateSetting('editorWordWrap', checked);
  }

  function handleToggleLineNumbers(checked: boolean) {
    updateSetting('editorLineNumbers', checked);
  }

  function handleToggleExportConfirm(checked: boolean) {
    updateSetting('exportConfirmDismissed', !checked);
  }
</script>

{#if open}
  <Dialog
    open
    role="dialog"
    ariaLabel="Settings"
    dismissible
    onDismiss={onClose}
    onClose={onClose}
    maxWidth="520px"
  >
    <h1 class="title">Settings</h1>
    <section class="section">
      <h2 class="section-title">Editor</h2>
      <label class="choice">
        <input
          type="checkbox"
          checked={settingsState.editorWordWrap}
          onchange={(e) => handleToggleWordWrap(e.currentTarget.checked)}
        />
        <span class="choice-text">
          <span class="choice-label">Word wrap</span>
          <span class="choice-description">
            Wrap long lines at the right edge of the editor. Visual only — no
            line breaks are added. {modLabel('Alt+Z')} toggles this.
          </span>
        </span>
      </label>
      <label class="choice">
        <input
          type="checkbox"
          checked={settingsState.editorLineNumbers}
          onchange={(e) => handleToggleLineNumbers(e.currentTarget.checked)}
        />
        <span class="choice-text">
          <span class="choice-label">Line numbers</span>
          <span class="choice-description">
            Show line numbers in the editor gutter.
          </span>
        </span>
      </label>
    </section>
    <section class="section">
      <h2 class="section-title">Code blocks</h2>
      <fieldset class="pretty-group">
        <legend class="pretty-legend">Pretty symbols</legend>
        {#each choices as choice (choice.value)}
          <label class="choice">
            <input
              type="radio"
              name="pretty-symbols"
              value={choice.value}
              checked={settingsState.prettySymbols === choice.value}
              onchange={() => handleSelect(choice.value)}
            />
            <span class="choice-text">
              <span class="choice-label">{choice.label}</span>
              <span class="choice-description">{choice.description}</span>
            </span>
          </label>
        {/each}
      </fieldset>
      <p class="scope-note">
        Applies to supported languages (Lean 4 today) in rendered code blocks,
        find, and export output. Edit and source text is unchanged.
      </p>
    </section>
    <section class="section">
      <h2 class="section-title">Export &amp; print</h2>
      <label class="choice">
        <input
          type="checkbox"
          checked={!settingsState.exportConfirmDismissed}
          onchange={(e) => handleToggleExportConfirm(e.currentTarget.checked)}
        />
        <span class="choice-text">
          <span class="choice-label">{exportConfirmSettingLabel()}</span>
          <span class="choice-description">
            Ask before exporting or printing so you can review the output
            theme and options. When off, your last-used options are applied
            without asking.
          </span>
        </span>
      </label>
    </section>
  </Dialog>
{/if}

<style>
  .title {
    font-size: 18px;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 16px;
    padding-right: 32px;
  }

  .section-title {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--text-secondary);
    margin: 0 0 8px;
  }

  .pretty-group {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-tertiary);
    padding: 8px 12px 10px;
    margin: 0;
    min-width: 0;
  }

  .pretty-legend {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
    padding: 0 4px;
  }

  .choice {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 6px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .choice:hover {
    background: var(--bg-hover);
  }

  .choice input[type='radio'],
  .choice input[type='checkbox'] {
    margin: 2px 0 0;
    accent-color: var(--accent);
    cursor: pointer;
    flex-shrink: 0;
  }

  .choice-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .choice-label {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--text-primary);
  }

  .choice-description {
    font-size: 12px;
    line-height: 1.45;
    color: var(--text-secondary);
  }

  .scope-note {
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-secondary);
    margin: 10px 0 0;
  }
</style>
