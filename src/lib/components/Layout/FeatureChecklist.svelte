<script lang="ts">
  import { tooltip } from '$lib/utils/tooltip';
  import type { FeatureToggle } from '$lib/utils/markdown-levels';

  interface Props {
    /** The feature toggles in display order (see compareFeatureToggles). */
    toggles: FeatureToggle[];
    /** The enabled feature ids (settings order). */
    enabledIds: string[];
    onToggle: (id: string, on: boolean) => void;
  }

  let { toggles, enabledIds, onToggle }: Props = $props();

  let enabledSet = $derived(new Set(enabledIds));
</script>

<div class="toggles-list">
  {#each toggles as t}
    <label class="toggle-row" use:tooltip title={t.label}>
      <input
        type="checkbox"
        checked={enabledSet.has(t.id)}
        onchange={(e) => onToggle(t.id, (e.currentTarget as HTMLInputElement).checked)}
        onclick={(e) => e.stopPropagation()}
      />
      <span class="toggle-label">{t.label}</span>
    </label>
  {/each}
</div>

<style>
  .toggles-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .toggle-row {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    padding: 2px 0;
  }

  .toggle-label {
    color: var(--text-primary);
  }
</style>
