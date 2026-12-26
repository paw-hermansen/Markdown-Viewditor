<script lang="ts">
  import DropdownButton, { type Choice } from '$lib/components/DropdownButton.svelte';
  import Icon from '$lib/components/Icon.svelte';
  import { settingsState, updateSetting } from '$lib/stores/settings.svelte';
  import type { PrettyMode } from '$lib/types';

  /**
   * Pretty-symbol display for code blocks: source forms render as their math
   * symbols (`Nat` → `ℕ`) inside matching highlight spans. Display sugar only
   * — the source and the editor keep the real text (see
   * `$lib/highlight/pretty/apply.ts`).
   */
  const choices: Choice<PrettyMode>[] = [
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

  // Local mirror, like ThemeSelector: commit through updateSetting only, so
  // the setting (and the re-render it triggers) stays one atomic change.
  let selected = $state<PrettyMode>(settingsState.prettySymbols);

  $effect(() => {
    selected = settingsState.prettySymbols;
  });

  function handleSelect(mode: PrettyMode) {
    updateSetting('prettySymbols', mode);
  }
</script>

<DropdownButton
  {choices}
  bind:value={selected}
  onSelect={handleSelect}
  title="Pretty symbols in code blocks"
  header="Pretty Symbols"
>
  {#snippet leadingIcon()}
    <Icon name="code" size={16} />
  {/snippet}
</DropdownButton>
