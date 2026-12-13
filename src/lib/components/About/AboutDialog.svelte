<script lang="ts">
  import { getVersion } from '@tauri-apps/api/app';
  import { relaunch } from '@tauri-apps/plugin-process';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { modLabel } from '$lib/utils/keyboard';
  import { shortcutKeys } from '$lib/commands/registry.svelte';
  import { updateStatus, checkForUpdates, updaterState } from '$lib/stores/update.svelte';
  import { settingsState, updateSetting } from '$lib/stores/settings.svelte';
  import Dialog from '$lib/components/Dialog.svelte';
  import { tick } from 'svelte';
  import { tooltip } from '$lib/utils/tooltip';
  import licenseText from '../../../../LICENSE?raw';

  interface Props {
    open: boolean;
    onClose: () => void;
  }

  let { open, onClose }: Props = $props();
  let activeTab = $state<'about' | 'shortcuts' | 'dependencies' | 'license'>('about');
  let appVersion = $state('');
  let uiState = $state<'idle' | 'checking' | 'downloading' | 'installing' | 'up-to-date' | 'error'>('idle');
  let updateMessage = $state('');
  let downloadPct = $state(0);

  // The dialog's own tab strip. Ctrl+Tab cycles these — it must never
  // cycle the document tabs behind the dialog.
  const TAB_IDS = ['about', 'shortcuts', 'dependencies', 'license'] as const;

  /** Link tooltip content: path emphasized, origin muted — never truncated. */
  function linkTip(url: string): { main: string; sub?: string } {
    // GitHub tree/blob URLs share their repo root across every docs link;
    // lead with the path and mute the shared origin.
    const m = url.match(
      /^https?:\/\/([^/]+\/[^/]+\/[^/]+)\/(?:tree|blob)\/[^/]+\/(.+)$/,
    );
    if (m) return { main: m[2], sub: m[1] };
    return { main: url.replace(/^https?:\/\//, '') };
  }

  function focusActiveTab() {
    document.getElementById(`tab-${activeTab}`)?.focus();
  }

  /** Ctrl+Tab / Ctrl+Shift+Tab — claimed at the window level while the
      dialog is open (focus is trapped inside it), so the window-level
      document-tab cycling never acts behind the dialog. Ctrl+PageUp /
      Ctrl+PageDown ride along as the alternate convention. Matching is on
      the physical key (e.code), like the command registry — some webviews
      report an odd e.key for the shifted combo. */
  function onDialogKeydown(e: KeyboardEvent) {
    if (!open || e.altKey || e.metaKey || !e.ctrlKey) return;
    let dir = 0;
    if (e.code === 'Tab') dir = e.shiftKey ? -1 : 1;
    // No-shift only: Ctrl+Shift+PageUp/Down is Move Tab Left/Right in the
    // app — the dialog has no reorderable tabs, so it stays inert here.
    else if (e.code === 'PageDown' && !e.shiftKey) dir = 1;
    else if (e.code === 'PageUp' && !e.shiftKey) dir = -1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    const i = TAB_IDS.indexOf(activeTab);
    activeTab = TAB_IDS[(i + dir + TAB_IDS.length) % TAB_IDS.length];
    focusActiveTab();
  }

  /** The ARIA tabs keyboard model: arrows/PageUp/PageDown/Home/End move
      and activate (matched on the physical key). Modifier combos belong
      to the dialog-level handler. */
  function onTablistKeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const i = TAB_IDS.indexOf(activeTab);
    let next = -1;
    switch (e.code) {
      case 'ArrowRight':
      case 'PageDown':
        next = (i + 1) % TAB_IDS.length;
        break;
      case 'ArrowLeft':
      case 'PageUp':
        next = (i - 1 + TAB_IDS.length) % TAB_IDS.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = TAB_IDS.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    activeTab = TAB_IDS[next];
    focusActiveTab();
  }

  // Focus lands on the active tab when the dialog opens.
  $effect(() => {
    if (open) tick().then(focusActiveTab);
  });

  // The Documentation list is a resource index, not a bullet list: one
  // link row per guide, with a single URL feeding both the tooltip and
  // the click handler.
  const docs = [
    {
      title: 'Markdown Examples',
      url: 'https://github.com/paw-hermansen/Markdown-Viewditor/tree/main/docs/Examples/Examples.md',
      desc: 'syntax reference for all supported markdown features',
    },
    {
      title: 'Custom Themes',
      url: 'https://github.com/paw-hermansen/Markdown-Viewditor/tree/main/docs/CustomThemes.md',
      desc: 'creating and installing custom CSS themes',
    },
    {
      title: 'Math Formulas',
      url: 'https://github.com/paw-hermansen/Markdown-Viewditor/tree/main/docs/Math.md',
      desc: 'KaTeX math rendering and delimiter syntax',
    },
    {
      title: 'Chemical Formulas',
      url: 'https://github.com/paw-hermansen/Markdown-Viewditor/tree/main/docs/Chemistry.md',
      desc: 'mhchem equations and physical units',
    },
    {
      title: 'Mermaid Diagrams',
      url: 'https://github.com/paw-hermansen/Markdown-Viewditor/tree/main/docs/Mermaid.md',
      desc: 'flowcharts, sequence diagrams, and more',
    },
    {
      title: 'Molecular Structures',
      url: 'https://github.com/paw-hermansen/Markdown-Viewditor/tree/main/docs/Smiles.md',
      desc: 'SMILES input, display options and export behavior',
    },
    {
      title: 'Layout Blocks',
      url: 'https://github.com/paw-hermansen/Markdown-Viewditor/tree/main/docs/Layout.md',
      desc: 'side-by-side cells in rows and grids',
    },
  ];

  $effect(() => {
    if (open) {
      getVersion().then((v) => (appVersion = v)).catch(() => (appVersion = '0.1.0'));
      if (updateStatus.available) {
        uiState = 'idle';
        updateMessage = `Version ${updateStatus.version} is available`;
      }
    }
  });

  async function handleCheckForUpdates() {
    if (uiState === 'checking' || uiState === 'downloading' || uiState === 'installing') return;
    uiState = 'checking';
    updateMessage = '';
    downloadPct = 0;
    const found = await checkForUpdates();
    if (found) {
      uiState = 'idle';
      updateMessage = `Version ${updateStatus.version} is available`;
    } else {
      uiState = 'up-to-date';
      updateMessage = 'You are on the latest version';
    }
  }

  async function handleDownloadAndInstall() {
    if (!updateStatus.pendingUpdate) return;
    try {
      uiState = 'downloading';
      updateMessage = 'Downloading...';
      downloadPct = 0;
      let total = 0;
      let downloaded = 0;
      await updateStatus.pendingUpdate.downloadAndInstall((event) => {
        if (event.event === 'Started' && event.data.contentLength) {
          total = event.data.contentLength;
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength ?? 0;
          if (total > 0) {
            downloadPct = Math.min(100, Math.round((downloaded / total) * 100));
            updateMessage = `Downloading... ${downloadPct}%`;
          }
        }
      });
      uiState = 'installing';
      updateMessage = 'Installing...';
      await relaunch();
    } catch (err) {
      uiState = 'error';
      updateMessage = err instanceof Error ? err.message : String(err);
    }
  }

  async function handleLink(url: string) {
    try {
      await openUrl(url);
    } catch (err) {
      console.warn('Failed to open URL:', err);
    }
  }

  const dependencies = [
    { name: 'Tauri v2', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://tauri.app' },
    { name: '@tauri-apps/api', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://tauri.app' },
    { name: 'tauri-plugin-fs', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: 'tauri-plugin-dialog', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: 'tauri-plugin-clipboard-manager', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: 'tauri-plugin-store', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: 'tauri-plugin-opener', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: 'tauri-plugin-updater', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: 'tauri-plugin-process', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: '@tauri-apps/plugin-dialog', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: '@tauri-apps/plugin-opener', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: '@tauri-apps/plugin-store', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: '@tauri-apps/plugin-updater', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: '@tauri-apps/plugin-process', license: 'MIT / Apache-2.0', copyright: 'Tauri Apps Contributors', url: 'https://github.com/tauri-apps/plugins-workspace' },
    { name: 'Svelte 5', license: 'MIT', copyright: 'Svelte Contributors', url: 'https://svelte.dev' },
    { name: 'SvelteKit', license: 'MIT', copyright: 'Svelte Contributors', url: 'https://kit.svelte.dev' },
    { name: 'Vite', license: 'MIT', copyright: 'Evan You', url: 'https://vitejs.dev' },
    { name: 'TypeScript', license: 'Apache-2.0', copyright: 'Microsoft Corp.', url: 'https://www.typescriptlang.org' },
    { name: 'CodeMirror 6', license: 'MIT', copyright: 'Marijn Haverbeke et al.', url: 'https://codemirror.net' },
    { name: 'markdown-it', license: 'MIT', copyright: 'Vitaly Puzrin, Alex Kocharin', url: 'https://github.com/markdown-it/markdown-it' },
    { name: 'markdown-it-highlightjs', license: 'Unlicense', copyright: 'Valérian Galliat', url: 'https://github.com/valeriangalliat/markdown-it-highlightjs' },
    { name: 'markdown-it-task-lists', license: 'ISC', copyright: 'Revin Guillen', url: 'https://github.com/revin/markdown-it-task-lists' },
    { name: 'mermaid', license: 'MIT', copyright: 'Knut Sveidqvist', url: 'https://github.com/mermaid-js/mermaid' },
    { name: 'smiles-drawer', license: 'MIT', copyright: 'GDB / Reymond Research Group', url: 'https://github.com/reymond-group/smilesDrawer' },
    { name: 'vega', license: 'BSD 3-Clause', copyright: 'University of Washington Interactive Data Lab', url: 'https://vega.github.io' },
    { name: 'vega-lite', license: 'BSD 3-Clause', copyright: 'University of Washington Interactive Data Lab', url: 'https://vega.github.io/vega-lite/' },
    { name: 'vega-interpreter', license: 'BSD 3-Clause', copyright: 'University of Washington Interactive Data Lab', url: 'https://github.com/vega/vega' },
    { name: 'chroma-js', license: 'BSD 3-Clause', copyright: 'Gregor Aisch', url: 'https://github.com/gka/chroma.js' },
    { name: 'markdown-it-footnote', license: 'MIT', copyright: 'Vitaly Puzrin, Alex Kocharin', url: 'https://github.com/markdown-it/markdown-it-footnote' },
    { name: 'markdown-it-mark', license: 'MIT', copyright: 'Vitaly Puzrin, Alex Kocharin', url: 'https://github.com/markdown-it/markdown-it-mark' },
    { name: 'markdown-it-anchor', license: 'Unlicense', copyright: 'Valérian Galliat', url: 'https://github.com/valeriangalliat/markdown-it-anchor' },
    { name: 'js-yaml', license: 'MIT', copyright: 'Vitaly Puzrin', url: 'https://github.com/nodeca/js-yaml' },
    { name: 'highlight.js', license: 'BSD 3-Clause', copyright: 'Ivan Sagalaev', url: 'https://highlightjs.org' },
    { name: 'html2canvas-pro', license: 'MIT', copyright: '2024-present yorickshan and html2canvas-pro contributors (fork of html2canvas by Niklas von Hertzen)', url: 'https://github.com/yorickshan/html2canvas-pro' },
    { name: 'serde', license: 'MIT / Apache-2.0', copyright: 'The Rust Project Developers', url: 'https://serde.rs' },
    { name: 'serde_json', license: 'MIT / Apache-2.0', copyright: 'The Rust Project Developers', url: 'https://github.com/serde-rs/json' },
    { name: 'thiserror', license: 'MIT / Apache-2.0', copyright: 'David Tolnay', url: 'https://github.com/dtolnay/thiserror' },
    { name: 'KaTeX', license: 'MIT', copyright: 'Khan Academy', url: 'https://katex.org' },
    { name: '@vscode/markdown-it-katex', license: 'MIT', copyright: 'Microsoft Corp.', url: 'https://github.com/microsoft/vscode-markdown-it-katex' },
    { name: 'mhchem (KaTeX contrib)', license: 'Apache-2.0', copyright: 'Martin Hensel, MathJax Consortium', url: 'https://github.com/mhchem/MathJax-mhchem' },
    { name: 'jszip', license: 'MIT / GPL-3.0', copyright: 'Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso', url: 'https://github.com/Stuk/jszip' },
    { name: 'mime_guess', license: 'MIT', copyright: 'Austin Bonander', url: 'https://github.com/abonander/mime_guess' },
    { name: 'percent-encoding', license: 'MIT / Apache-2.0', copyright: 'The rust-url developers', url: 'https://github.com/servo/rust-url' },
    { name: 'base64', license: 'MIT / Apache-2.0', copyright: 'Alice Maz', url: 'https://github.com/marshallpierce/rust-base64' },
    { name: 'dunce', license: 'CC0-1.0 / MIT-0 / Apache-2.0', copyright: 'Kornel', url: 'https://gitlab.com/kornelski/dunce' },
    { name: 'resvg', license: 'Apache-2.0 / MIT', copyright: 'the Resvg Authors', url: 'https://github.com/linebender/resvg' },
    { name: 'usvg', license: 'Apache-2.0 / MIT', copyright: 'the Resvg Authors', url: 'https://github.com/linebender/resvg' },
    { name: 'tiny-skia', license: 'BSD 3-Clause', copyright: 'Google Inc., Yevhenii Reizner', url: 'https://github.com/linebender/tiny-skia' },
    { name: 'objc2', license: 'MIT', copyright: 'Mads Marquart', url: 'https://github.com/madsmtm/objc2' },
    { name: 'objc2-web-kit', license: 'MIT / Apache-2.0 / Zlib', copyright: 'Mads Marquart', url: 'https://github.com/madsmtm/objc2' },
    { name: 'objc2-foundation', license: 'MIT', copyright: 'Mads Marquart', url: 'https://github.com/madsmtm/objc2' },
    { name: 'block2', license: 'MIT', copyright: 'Mads Marquart', url: 'https://github.com/madsmtm/objc2' },
    { name: 'typst / typst-pdf / typst-assets', license: 'MIT / Apache-2.0', copyright: 'The Typst Project Developers', url: 'https://typst.app' },
    { name: 'fontdb', license: 'MIT / Apache-2.0', copyright: 'Yevhenii Reizner', url: 'https://github.com/RazrFalcon/fontdb' },
    { name: 'Feather Icons', license: 'MIT', copyright: 'Cole Bemis', url: 'https://feathericons.com' },
  ];
</script>

<svelte:window onkeydown={onDialogKeydown} />

{#if open}
  <Dialog
    open
    role="dialog"
    ariaLabel="About Markdown Viewditor"
    dismissible
    onDismiss={onClose}
    onClose={onClose}
    maxWidth="560px"
    padding="0"
  >
      <div class="header">
        <h1>Markdown Viewditor</h1>
        <p class="version">Version {appVersion || '0.1.0'}</p>
      </div>

      <div class="tabs" role="tablist" tabindex="-1" onkeydown={onTablistKeydown}>
        <button class="tab" class:active={activeTab === 'about'} role="tab" tabindex={activeTab === 'about' ? 0 : -1} id="tab-about" aria-selected={activeTab === 'about'} aria-controls="panel-about" onclick={() => activeTab = 'about'}>About</button>
        <button class="tab" class:active={activeTab === 'shortcuts'} role="tab" tabindex={activeTab === 'shortcuts' ? 0 : -1} id="tab-shortcuts" aria-selected={activeTab === 'shortcuts'} aria-controls="panel-shortcuts" onclick={() => activeTab = 'shortcuts'}>Keyboard Shortcuts</button>
        <button class="tab" class:active={activeTab === 'dependencies'} role="tab" tabindex={activeTab === 'dependencies' ? 0 : -1} id="tab-dependencies" aria-selected={activeTab === 'dependencies'} aria-controls="panel-dependencies" onclick={() => activeTab = 'dependencies'}>Dependencies</button>
        <button class="tab" class:active={activeTab === 'license'} role="tab" tabindex={activeTab === 'license' ? 0 : -1} id="tab-license" aria-selected={activeTab === 'license'} aria-controls="panel-license" onclick={() => activeTab = 'license'}>License</button>
      </div>

      <div class="tab-content">
        {#if activeTab === 'about'}
          <div role="tabpanel" id="panel-about" aria-labelledby="tab-about">
          <section>
            {#if updaterState.enabled}
            <h2>Updates</h2>
            <div class="update-row">
              <button
                class="btn"
                onclick={handleCheckForUpdates}
                disabled={uiState === 'checking' || uiState === 'downloading' || uiState === 'installing'}
              >
                {#if uiState === 'checking'}
                  Checking...
                {:else if uiState === 'downloading'}
                  Downloading
                {:else if uiState === 'installing'}
                  Installing
                {:else}
                  Check for Updates
                {/if}
              </button>
              {#if updateStatus.available}
                <button class="btn primary" onclick={handleDownloadAndInstall} disabled={uiState === 'downloading' || uiState === 'installing'}>
                  Download &amp; Install {updateStatus.version}
                </button>
              {/if}
              {#if updateMessage}
                <span class="update-msg" class:error={uiState === 'error'}>{updateMessage}</span>
              {/if}
            </div>
            {#if uiState === 'downloading'}
              <div
                class="progress"
                role="progressbar"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={downloadPct}
                aria-label="Download progress"
              >
                <div class="progress-fill" style:width="{downloadPct}%"></div>
              </div>
            {/if}
            <label class="auto-check-toggle">
              <input
                type="checkbox"
                checked={settingsState.autoCheckUpdates}
                onchange={() => updateSetting('autoCheckUpdates', !settingsState.autoCheckUpdates)}
              />
              <span>Auto-check for updates on startup</span>
            </label>
            <p class="muted">In-app updates are disabled when running inside Flatpak or the Windows Store — use your system updater there.</p>
            {/if}
          </section>

          <section>
            <h2>Author</h2>
            <p>Paw Hermansen<br/><span class="muted">Retired Senior Software Developer</span></p>
          </section>

          <section>
            <h2>Project</h2>
            <p>
              <button class="link" use:tooltip={linkTip('https://github.com/paw-hermansen/Markdown-Viewditor')} onclick={() => handleLink('https://github.com/paw-hermansen/Markdown-Viewditor')}>github.com/paw-hermansen/Markdown-Viewditor</button>
            </p>
          </section>

          <section>
            <h2>Privacy Policy</h2>
            <p>
              <button class="link" use:tooltip={linkTip('https://github.com/paw-hermansen/Markdown-Viewditor/blob/main/PRIVACY-POLICY.md')} onclick={() => handleLink('https://github.com/paw-hermansen/Markdown-Viewditor/blob/main/PRIVACY-POLICY.md')}>PRIVACY-POLICY.md</button>
            </p>
          </section>

          <section>
            <h2>AI-Augmented Development</h2>
            <p>
              This application was built by a human Senior Software Developer with the help of
              <button class="link" use:tooltip={linkTip('https://opencode.ai')} onclick={() => handleLink('https://opencode.ai')}>OpenCode</button>,
              an AI-powered coding assistant, drawing on several AI models and specialized skill files.
            </p>
          </section>

          <section>
            <h2>License</h2>
            <p>
              Licensed under the
              <button class="link" onclick={() => activeTab = 'license'}>MIT License</button>.
              You are free to use, modify, and distribute this software.
            </p>
          </section>

          <section>
            <h2>Documentation</h2>
            <p>Detailed guides and references are available on GitHub:</p>
            <div class="doc-rows">
              {#each docs as doc}
                <div class="doc-row">
                  <button class="link" use:tooltip={linkTip(doc.url)} onclick={() => handleLink(doc.url)}>{doc.title}</button>
                  <span class="doc-desc">{doc.desc}</span>
                </div>
              {/each}
            </div>
          </section>
          </div>
        {/if}

        {#if activeTab === 'shortcuts'}
          <div role="tabpanel" id="panel-shortcuts" aria-labelledby="tab-shortcuts">
          {#snippet keys(id: string)}
            {#each shortcutKeys(id) as k, i}{#if i > 0}&nbsp;+&nbsp;{/if}<kbd class="shortcut-key">{modLabel(k)}</kbd>{/each}
          {/snippet}
          <section>
            <h2>Command Palette</h2>
            <p>Press <kbd class="shortcut-key">{modLabel('Ctrl')}</kbd> + <kbd class="shortcut-key">{modLabel('Shift')}</kbd> + <kbd class="shortcut-key">P</kbd> to open the Command Palette for quick access to all commands.</p>
          </section>

          <section>
            <h2>File</h2>
            <table class="ref-table">
              <thead><tr><th>Action</th><th>Shortcut</th></tr></thead>
              <tbody>
                <tr><td>New File</td><td>{@render keys('file.new')}</td></tr>
                <tr><td>Open File</td><td>{@render keys('file.open')}</td></tr>
                <tr><td>Save</td><td>{@render keys('file.save')}</td></tr>
                <tr><td>Save As</td><td>{@render keys('file.save-as')}</td></tr>
                <tr><td>Reload from Disk</td><td>{@render keys('file.reload')}</td></tr>
                <tr><td>Quit</td><td>{@render keys('file.quit')}</td></tr>
                <tr><td>Print</td><td>{@render keys('file.print')}</td></tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2>Find and Replace</h2>
            <table class="ref-table">
              <thead><tr><th>Action</th><th>Shortcut</th></tr></thead>
              <tbody>
                <tr><td>Find in Document</td><td>{@render keys('edit.find')}</td></tr>
                <tr><td>Replace in Document</td><td>{@render keys('edit.replace')} (toggles the replace row)</td></tr>
                <tr><td>Find Next</td><td>{@render keys('edit.find-next')} (or <kbd class="shortcut-key">Enter</kbd> in the find bar)</td></tr>
                <tr><td>Find Previous</td><td>{@render keys('edit.find-prev')} (or <kbd class="shortcut-key">Shift</kbd> + <kbd class="shortcut-key">Enter</kbd>)</td></tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2>Undo and Redo</h2>
            <table class="ref-table">
              <thead><tr><th>Action</th><th>Shortcut</th></tr></thead>
              <tbody>
                <tr><td>Undo</td><td>{@render keys('edit.undo')}</td></tr>
                <tr><td>Redo</td><td>{@render keys('edit.redo')} (or <kbd class="shortcut-key">{modLabel('Ctrl')}</kbd> + <kbd class="shortcut-key">Y</kbd>)</td></tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2>Format</h2>
            <table class="ref-table">
              <thead><tr><th>Action</th><th>Shortcut</th></tr></thead>
              <tbody>
                <tr><td>Bold</td><td>{@render keys('edit.bold')}</td></tr>
                <tr><td>Italic</td><td>{@render keys('edit.italic')}</td></tr>
                <tr><td>Strikethrough</td><td>{@render keys('edit.strikethrough')}</td></tr>
                <tr><td>Highlight</td><td>{@render keys('edit.highlight')}</td></tr>
                <tr><td>Heading</td><td>{@render keys('edit.heading')}</td></tr>
                <tr><td>Insert Link</td><td>{@render keys('edit.link')}</td></tr>
                <tr><td>Insert Image</td><td>{@render keys('edit.image')}</td></tr>
                <tr><td>Inline Code / Code Block</td><td>{@render keys('edit.code')} (toggles)</td></tr>
                <tr><td>Bullet List</td><td>{@render keys('edit.bullet')}</td></tr>
                <tr><td>Numbered List</td><td>{@render keys('edit.numbered')}</td></tr>
                <tr><td>Format Document</td><td>{@render keys('format.document')}</td></tr>
                <tr><td>Format Current Paragraph</td><td>{@render keys('format.paragraph')}</td></tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2>Tabs</h2>
            <table class="ref-table">
              <thead><tr><th>Action</th><th>Shortcut</th></tr></thead>
              <tbody>
                <tr><td>Close Tab</td><td>{@render keys('tab.close')}</td></tr>
                <tr><td>Next / Previous Tab</td><td>{@render keys('tab.next')} / {@render keys('tab.prev')}</td></tr>
                <tr><td>Move Tab Left / Right</td><td>{@render keys('tab.moveLeft')} / {@render keys('tab.moveRight')}</td></tr>
                <tr><td>Reorder a Tab by Drag</td><td>drag it with the mouse (tap-hold on a touch screen)</td></tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2>View</h2>
            <table class="ref-table">
              <thead><tr><th>Action</th><th>Shortcut</th></tr></thead>
              <tbody>
                <tr><td>Cycle View Mode</td><td>{@render keys('view.cycle')}</td></tr>
                <tr><td>Zoom In</td><td>{@render keys('view.zoom-in')} (or <kbd class="shortcut-key">=</kbd>)</td></tr>
                <tr><td>Zoom Out</td><td>{@render keys('view.zoom-out')}</td></tr>
                <tr><td>Reset Zoom</td><td>{@render keys('view.zoom-reset')}</td></tr>
                <tr><td>Zoom with Mouse Wheel</td><td><kbd class="shortcut-key">{modLabel('Ctrl')}</kbd> + scroll (pinch on a macOS trackpad)</td></tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2>Help</h2>
            <table class="ref-table">
              <thead><tr><th>Action</th><th>Shortcut</th></tr></thead>
              <tbody>
                <tr><td>About</td><td>{@render keys('help.about')}</td></tr>
              </tbody>
            </table>
          </section>
          </div>
        {/if}

        {#if activeTab === 'dependencies'}
          <div role="tabpanel" id="panel-dependencies" aria-labelledby="tab-dependencies">
          <section>
            <h2>Third-Party Libraries ({dependencies.length})</h2>
            <table class="deps-table">
              <thead>
                <tr><th>Library</th><th>License</th><th>Copyright</th></tr>
              </thead>
              <tbody>
                {#each dependencies as dep}
                  <tr>
                    <td><button class="link" use:tooltip={linkTip(dep.url)} onclick={() => handleLink(dep.url)}>{dep.name}</button></td>
                    <td>{dep.license}</td>
                    <td class="muted">{dep.copyright}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </section>
          </div>
        {/if}

        {#if activeTab === 'license'}
          <div role="tabpanel" id="panel-license" aria-labelledby="tab-license">
          <section>
            <h2>MIT License</h2>
            <pre class="license-text">{licenseText}</pre>
          </section>
          </div>
        {/if}
      </div>
  </Dialog>
{/if}

<style>
  .header {
    padding: 28px 28px 0;
  }

  h1 {
    font-size: 22px;
    font-weight: 700;
    margin-bottom: 4px;
  }

  .version {
    color: var(--text-secondary);
    font-size: 14px;
    margin-bottom: 20px;
  }

  .update-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }

  .progress {
    width: 100%;
    height: 4px;
    margin: 8px 0 6px;
    background: var(--bg-tertiary);
    border-radius: var(--radius-full);
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    background: var(--accent);
    border-radius: var(--radius-full);
    transition: width 150ms ease-out;
  }

  .update-msg {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .update-msg.error {
    color: var(--accent-danger);
  }

  .auto-check-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    font-size: 13px;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .auto-check-toggle input {
    accent-color: var(--accent);
    cursor: pointer;
  }

  .tabs {
    display: flex;
    gap: 0;
    border-bottom: 1px solid var(--border);
    padding: 0 28px;
  }

  .tab {
    padding: 8px 16px;
    border: none;
    background: transparent;
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
    transition:
      background 150ms ease-in-out,
      color 150ms ease-in-out,
      border-color 150ms ease-in-out,
      opacity 150ms ease-in-out;
  }

  .tab:hover {
    color: var(--text-primary);
  }

  .tab.active {
    color: var(--accent);
    border-bottom-color: var(--accent);
  }

  .tab-content {
    padding: 20px 28px 28px;
  }

  section {
    margin-bottom: 20px;
  }

  section:last-child {
    margin-bottom: 0;
  }

  h2 {
    font-size: 13px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--text-primary);
    margin-bottom: 8px;
  }

  p {
    font-size: 14px;
    line-height: 1.6;
    color: var(--text-primary);
  }

  .muted {
    color: var(--text-muted);
    font-size: 13px;
  }

  .link {
    color: var(--accent);
    text-decoration: none;
    cursor: pointer;
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    font-size: inherit;
    line-height: inherit;
    vertical-align: baseline;
    text-align: left;
    position: relative;
  }

  .link:hover {
    text-decoration: underline;
  }

  /* Documentation rows: a resource index — link title with its
     description beneath, separated by hairlines. */
  .doc-rows {
    margin-top: 4px;
  }

  .doc-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 9px 0;
  }

  .doc-row + .doc-row {
    border-top: 1px solid var(--border);
  }

  .doc-desc {
    font-size: 13px;
    color: var(--text-muted);
    line-height: 1.5;
  }

  .shortcut-key {
    display: inline-block;
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    border-radius: var(--radius-xs);
    padding: 1px 6px;
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.6;
    color: var(--text-primary);
    box-shadow: 0 1px 0 var(--border);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin: 8px 0;
    font-size: 13px;
  }

  th, td {
    text-align: left;
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
  }

  th {
    color: var(--text-muted);
    font-weight: 600;
    font-size: 12px;
  }

  .deps-table td:nth-child(3) {
    font-size: 12px;
  }

  .deps-table tbody tr:nth-child(even) {
    background: var(--bg-tertiary);
  }

  .license-text {
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 16px;
    overflow-y: auto;
    max-height: min(400px, 50vh);
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.6;
    color: var(--text-primary);
    white-space: pre-wrap;
    word-wrap: break-word;
    margin-top: 8px;
  }
</style>
