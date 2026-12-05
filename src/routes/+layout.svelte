<script lang="ts">
  import '../app.css';
  import { loadSettings, settingsState } from '$lib/stores/settings.svelte';
  import { loadWarningsLog } from '$lib/stores/warnings-log.svelte';
  import { applySavedZoom } from '$lib/stores/zoom.svelte';
  import { loadUserThemes } from '$lib/utils/user-themes';
  import { applyTheme } from '$lib/utils/themes';
  import { setTheme } from '$lib/stores/viewer.svelte';
  import { onMount } from 'svelte';

  let { children } = $props();
  let ready = $state(false);

  onMount(async () => {
    await loadSettings();
    await loadWarningsLog();
    await loadUserThemes();
    setTheme(settingsState.viewerTheme);
    await applyTheme(settingsState.viewerTheme);
    await applySavedZoom();

    ready = true;

    document.addEventListener('contextmenu', (e) => e.preventDefault());
  });
</script>

{#if ready}
  {@render children()}
{/if}
