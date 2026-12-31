<script lang="ts">
  import { untrack } from 'svelte';
  import Dialog from '$lib/components/Dialog.svelte';
  import SelectField from '$lib/components/SelectField.svelte';
  import { imageOptionGroups } from '$lib/export/image-options';
  import type { OptionGroup } from '$lib/export/types';
  import {
    visualKindLabel,
    type VisualSource,
  } from '$lib/utils/visual-source';

  interface Props {
    visual: VisualSource;
    initialOptions: Record<string, unknown>;
    onCancel: () => void;
    onConfirm: (options: Record<string, unknown>) => void;
  }

  let { visual, initialOptions, onCancel, onConfirm }: Props = $props();

  const groups: OptionGroup[] = imageOptionGroups();
  let currentOptions = $state<Record<string, unknown>>({
    ...untrack(() => initialOptions),
  });
  let confirmButton: HTMLButtonElement | undefined = $state(undefined);

  const title = $derived(`Download ${visualKindLabel(visual.kind)} as PNG`);

  function setOption(id: string, value: unknown) {
    currentOptions = { ...currentOptions, [id]: value };
  }

  function handleConfirm() {
    onConfirm({ ...currentOptions });
  }
</script>

<Dialog
  open
  role="dialog"
  ariaLabel={title}
  ariaDescribedby="visual-download-desc"
  dismissible
  onDismiss={onCancel}
  initialFocus={confirmButton}
  maxWidth="440px"
>
  <h2 class="title">{title}</h2>
  <p id="visual-download-desc" class="description">
    Choose the PNG resolution and background. These choices are remembered for
    the next download.
  </p>

  <div class="options">
    {#each groups as group (group.id)}
      <fieldset class="option-group">
        <legend class="option-group-label">{group.label}</legend>
        {#each group.options as opt (opt.id)}
          <div class="option">
            {#if opt.kind === 'toggle'}
              <label class="option-control" for={`visual-opt-${opt.id}`}>
                <input
                  id={`visual-opt-${opt.id}`}
                  type="checkbox"
                  checked={Boolean(currentOptions[opt.id] ?? opt.value)}
                  onchange={(e) =>
                    setOption(
                      opt.id,
                      (e.currentTarget as HTMLInputElement).checked,
                    )}
                />
                <span>{opt.label}</span>
              </label>
            {:else if opt.kind === 'select'}
              <div class="option-control select-row">
                <label class="select-label" for={`visual-opt-${opt.id}`}>
                  {opt.label}
                </label>
                <SelectField
                  id={`visual-opt-${opt.id}`}
                  label={opt.label}
                  value={String(currentOptions[opt.id] ?? opt.value)}
                  choices={(opt.choices ?? []).map((c) => ({
                    value: String(c.value),
                    label: c.label,
                  }))}
                  onSelect={(raw) => {
                    const match = opt.choices?.find(
                      (c) => String(c.value) === raw,
                    );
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

  <div class="actions">
    <button class="btn" onclick={onCancel}>Cancel</button>
    <button
      bind:this={confirmButton}
      class="btn primary"
      onclick={handleConfirm}
    >
      Save PNG…
    </button>
  </div>
</Dialog>

<style>
  .title {
    font-size: 15px;
    font-weight: 600;
    margin: 0 0 8px 0;
  }

  .description {
    font-size: 13px;
    line-height: 1.5;
    color: var(--text-secondary);
    margin: 0 0 16px 0;
  }

  .options {
    margin: 16px 0 12px;
    padding: 12px;
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .option-group {
    border: none;
    padding: 0;
    margin: 0;
    min-width: 0;
  }

  .option-group-label {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-secondary);
    margin: 0 0 8px 0;
    padding: 0;
  }

  .option {
    margin-bottom: 10px;
  }

  .option:last-child {
    margin-bottom: 0;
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

  .option-hint {
    font-size: 11px;
    line-height: 1.4;
    color: var(--text-secondary);
    margin: 4px 0 0 24px;
  }

  .select-row + .option-hint {
    margin-left: 0;
  }
</style>
