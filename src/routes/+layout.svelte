<script lang="ts">
  import '../app.css';
  import { loadSettings, settingsState } from '$lib/stores/settings.svelte';
  import { initWarningsLog, destroyWarningsLog } from '$lib/stores/warnings-log.svelte';
  import { applySavedZoom } from '$lib/stores/zoom.svelte';
  import { loadUserThemes } from '$lib/utils/user-themes';
  import { applyTheme } from '$lib/utils/themes';
  import { setTheme } from '$lib/stores/viewer.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { onMount, onDestroy } from 'svelte';

  let { children } = $props();
  let ready = $state(false);

  onMount(async () => {
    await loadSettings();
    await initWarningsLog();
    await loadUserThemes();
    setTheme(settingsState.viewerTheme);
    await applyTheme(settingsState.viewerTheme);
    await applySavedZoom();

    ready = true;

    document.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  onDestroy(() => destroyWarningsLog());
</script>

{#if ready}
  {@render children()}
{:else}
  <!-- The window paints its (correct) skin immediately; this fills the
       brief settings-load wait so startup is never a blank frame. -->
  <div class="boot" role="status" aria-label="Starting">
    <Spinner size={20} />
  </div>
{/if}

<style>
  .boot {
    height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
  }
</style>
