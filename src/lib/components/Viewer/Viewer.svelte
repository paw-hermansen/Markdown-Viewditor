<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { renderMarkdown, syncViewerBackground } from '$lib/utils/markdown';
  import { resolveLink } from '$lib/utils/path';
  import { viewerState } from '$lib/stores/viewer.svelte';
  import { fileState } from '$lib/stores/file.svelte';
  import { createRenderScheduler } from '$lib/stores/render-scheduler.svelte';
  import { bustImageCache } from '$lib/utils/image-cache-bust';
  import {
    captureScrollAnchor,
    restoreScrollPosition,
    waitForImages
  } from '$lib/utils/scroll-restore';
  import {
    restoreViewerAnchor,
    type ViewportAnchor
  } from '$lib/utils/zoom-scroll-anchor';
  import { parseTaskMarker } from '$lib/utils/task-toggle';
  import {
    observeMathTagFit,
    updateMathTagFit
  } from '$lib/extensions/katex/math-tag-fit';
  import { settingsState } from '$lib/stores/settings.svelte';
  import { openUrl, openPath } from '@tauri-apps/plugin-opener';
  import { writeText } from '@tauri-apps/plugin-clipboard-manager';
  import type { Frontmatter } from '$lib/types';
  import type { CodeBlockSource } from '$lib/utils/code-block-copy';
  import type { VisualSource } from '$lib/utils/visual-source';
  import { attachCodeCopy, type CodeCopyController } from './code-copy';
  import {
    attachVisualActions,
    type VisualActionsController,
    type VisualActionRequest
  } from './visual-actions';
  import VisualDownloadDialog from './VisualDownloadDialog.svelte';
  import { imageOptionGroups } from '$lib/export/image-options';
  import { OPTION_SETTING } from '$lib/export/option-settings';
  import {
    IMAGE_RESOLUTION_OPTION_ID,
    IMAGE_TRANSPARENT_BG_OPTION_ID
  } from '$lib/export/option-ids';
  import Spinner from '$lib/components/Spinner.svelte';
  import { toast } from '$lib/stores/toast.svelte';
  import '$lib/styles/markdown.css';
  import '$lib/styles/viewer-code-copy.css';
  import '$lib/styles/viewer-visual-actions.css';

  function isMarkdownFile(path: string): boolean {
    const lower = path.toLowerCase();
    return lower.endsWith('.md') || lower.endsWith('.markdown');
  }

  interface Props {
    content: string;
    loading?: boolean;
    /** Editor-only view mode: the pane is hidden and renders are deferred. */
    hidden?: boolean;
    onViewerReady?: (element: HTMLDivElement) => void;
    onLocalMarkdownOpen?: (path: string) => void;
    /** Fired after each committed render (find marks repaint here). */
    onRendered?: () => void;
    /**
     * Toggle the task-list checkbox rendered for 1-based source line `line`
     * (a checkbox click). Returns whether the source edit was applied; false
     * snaps the checkbox back to what the source says.
     */
    onTaskToggle?: (line: number) => boolean;
  }

  let {
    content,
    loading = false,
    hidden = false,
    onViewerReady,
    onLocalMarkdownOpen,
    onRendered,
    onTaskToggle
  }: Props = $props();

  let html = $state('');
  let frontmatter: Frontmatter | null = $state(null);
  let codeBlocks = $state<CodeBlockSource[]>([]);
  let visuals = $state<VisualSource[]>([]);
  let downloadVisual = $state<VisualSource | null>(null);
  let downloadInitialOptions = $state<Record<string, unknown>>({});
  // Non-reactive download target + controller (DOM nodes must not be proxied).
  let downloadRequest: VisualActionRequest | null = null;
  let visualActions: VisualActionsController | null = null;
  let codeCopy: CodeCopyController | null = null;
  let codeCopyStatus = $state('');
  let codeCopyAnnounceSeq = 0;
  let renderKey = $state(0);
  let viewerElement: HTMLDivElement | undefined = $state(undefined);
  let viewerContentElement: HTMLDivElement | undefined = $state(undefined);
  // Non-reactive flag: tracks whether the viewer has rendered at least once.
  // Used to skip the debounce on the initial load without creating a
  // dependency on `html`/`frontmatter` (which would cause the effect to
  // re-fire whenever the render completes and schedule a spurious timer).
  let hasRenderedOnce = false;
  // Non-reactive: the theme of the last completed render, so the render
  // effect can tell a theme change (a major, cache-missing re-render) from a
  // routine content change. null = nothing rendered yet.
  let lastRenderedTheme: string | null = null;
  // Non-reactive: the content of the last completed render, so the render
  // guard can tell "already on screen" from "deferred while the pane was
  // hidden" (see ensureRendered). null = nothing rendered yet.
  let lastRenderedContent: string | null = null;
  // Non-reactive: the pretty-symbols mode of the last completed render (the
  // display sugar is applied to the committed DOM; a change rebuilds it).
  let lastRenderedPretty: string | null = null;

  // Ghosted busy overlay ("Rendering…") semantics — major renders
  // only, synchronous raise, drop-on-DOM, per-request ownership — live in
  // the render scheduler (see $lib/stores/render-scheduler.svelte.ts and
  // .agents/guides/zoom-theme-ui.md "Render busy overlay").
  const scheduler = createRenderScheduler();

  // The code-copy and visual-actions controllers wrap rendered blocks in
  // temporary shells, moving nodes owned by Svelte's {@html} block out of
  // its sibling range. Svelte removes the old content by walking siblings
  // from the block's first to its last node; if those wrappers are still
  // present when {@html} updates, the walk stops at the first wrapper
  // boundary and leaves the rest of the old document in place (new content
  // then lands after stale blocks). Restore the original DOM BEFORE changing
  // html/renderKey so Svelte always removes a clean, unwrapped range.
  let decorationEpoch = 0;
  function restoreRenderedDecorations() {
    // Invalidate a pending attach scheduled by the previous render's effect
    // (tick().then(...)) so it cannot re-wrap the old DOM after the restore.
    decorationEpoch += 1;
    codeCopy?.destroy();
    codeCopy = null;
    visualActions?.destroy();
    visualActions = null;
  }

  /**
   * The heavy-work reporter for a render task: the Mermaid pre-render pass
   * counts the diagrams it is about to (re)render and the overlay rises for
   * the heavy cases. Two or more diagrams = a theme/directive change or a
   * multi-diagram paste; a single re-render is quick and must not flicker.
   */
  function heavyWorkOverlay(raiseBusy: () => void) {
    return (pendingWork: number) => {
      if (pendingWork >= 2) raiseBusy();
    };
  }

  /** The shared render body: render `currentContent` and commit it to the DOM. */
  function makeRenderTask(currentContent: string, theme: string) {
    return async (
      generation: number,
      clearBusy: () => void,
      raiseBusy: () => void
    ) => {
      // The pane may have been hidden after this render was scheduled (the
      // editor-only render guard): defer the work to ensureRendered()
      // instead of rendering into a hidden pane.
      if (untrack(() => hidden)) return;
      const result = await renderMarkdown(currentContent, fileState.currentFile, {
        onHeavyRenderWork: heavyWorkOverlay(raiseBusy),
        collectCodeBlocks: true,
        collectVisuals: true,
      });
      if (!scheduler.isCurrent(generation)) return;
      // Detach DOM-wrapping decorations before Svelte replaces {@html}.
      restoreRenderedDecorations();
      // A pretty-symbols change re-renders to REBUILD the DOM: the previous
      // substitution is display sugar over the rendered spans, and turning
      // it off needs the original text back (the render effect tracks the
      // setting for this).
      const pretty = untrack(() => settingsState.prettySymbols);
      if (pretty !== lastRenderedPretty) {
        lastRenderedPretty = pretty;
        renderKey += 1;
      }
      html = result.html;
      frontmatter = result.frontmatter;
      codeBlocks = result.codeBlocks ?? [];
      visuals = result.visuals ?? [];
      lastRenderedContent = currentContent;
      lastRenderedTheme = theme;
      hasRenderedOnce = true;
      await tick();
      // The DOM is committed: anything that tracks it (find marks) repaints.
      onRendered?.();
      // Drop the overlay once the new content is actually on screen; the
      // request's finish() clears it as a fallback for early returns.
      clearBusy();
    };
  }

  $effect(() => {
    const currentContent = content;
    const theme = viewerState.theme;
    // Pretty-symbols display is applied to the committed DOM (see
    // handleRendered); a settings flip must re-render — tracked here.
    void settingsState.prettySymbols;
    // A theme change re-renders every Mermaid diagram (the cache is
    // theme-keyed) — the expensive case the busy overlay exists for. The
    // first render of a document counts as major too (lazy extension init).
    const major = !hasRenderedOnce || theme !== lastRenderedTheme;
    // Render guard: while the pane is hidden (editor-only mode) the render
    // work is deferred to ensureRendered() once the pane is shown again.
    // `hidden` is read through untrack so showing/hiding does not re-run
    // this effect — that would re-render unchanged content on every
    // view-mode switch, the cost the mounted panes are meant to avoid.
    if (untrack(() => hidden)) return;
    // Major renders (first render of a document, theme change) start
    // immediately — they are discrete actions, not typing. Routine content
    // changes keep the 150 ms debounce.
    const request = scheduler.requestRender(
      makeRenderTask(currentContent, theme),
      major ? 0 : 150,
      major
    );

    return request.cancel;
  });

  // Derive --viewer-bg from the theme's #viewer-content background. Runs
  // here — not from a startup rAF in setTheme — because at startup the
  // element does not exist yet when that rAF is scheduled, and a frame
  // flushed early (e.g. by the persisted zoom applying at launch) makes it
  // miss, leaving the app on the generic palette. See syncViewerBackground.
  $effect(() => {
    const el = viewerContentElement;
    void viewerState.theme;
    if (!el) return;
    syncViewerBackground();
  });

  $effect(() => {
    const el = viewerContentElement;
    if (!el) return;
    el.addEventListener('error', handleImageError, true);
    return () => {
      el.removeEventListener('error', handleImageError, true);
    };
  });

  let tooltipEl: HTMLDivElement | undefined = $state(undefined);
  let activeWrapper: Element | null = null;

  $effect(() => {
    const container = viewerContentElement;
    const tooltip = tooltipEl;
    if (!container || !tooltip) return;

    function onMove(e: MouseEvent) {
      const target = e.target as HTMLElement;

      // Image tooltips take priority (an image inside a link shows the image
      // alt/src, not the URL).
      const imgWrapper = target?.closest?.('.img-tooltip-wrapper');
      if (imgWrapper) {
        if (imgWrapper !== activeWrapper) {
          const text = imgWrapper.getAttribute('data-tooltip');
          if (!text) {
            tooltip!.style.display = 'none';
            activeWrapper = null;
            return;
          }
          tooltip!.textContent = text;
          activeWrapper = imgWrapper;
        }
        tooltip!.style.display = 'block';
      } else {
        // Link URL tooltip: show the href when hovering a link.
        const link = target?.closest?.('a[data-href]');
        if (link) {
          if (link !== activeWrapper) {
            tooltip!.textContent = link.getAttribute('data-href');
            activeWrapper = link;
          }
          tooltip!.style.display = 'block';
        } else {
          if (activeWrapper) {
            tooltip!.style.display = 'none';
            activeWrapper = null;
          }
          return;
        }
      }

      // Let the tooltip render at its natural (unconstrained) width, then
      // measure and position with viewport clamping.
      tooltip!.style.maxWidth = 'none';
      const pad = 12;
      const tw = tooltip!.offsetWidth;
      const th = tooltip!.offsetHeight;
      let x = e.clientX + pad;
      let y = e.clientY + pad;
      let openLeft = false;
      if (x + tw > window.innerWidth - 4) {
        x = e.clientX - tw - pad;
        openLeft = true;
      }
      if (y + th > window.innerHeight - 4) {
        y = e.clientY - th - pad;
      }
      // Widen the tooltip to fill available space (up to its natural width)
      // so long URLs are more readable.
      const avail = openLeft
        ? e.clientX - pad - 4
        : window.innerWidth - e.clientX - pad - 4;
      if (tw > avail) {
        tooltip!.style.maxWidth = `${avail}px`;
      }
      tooltip!.style.left = `${x}px`;
      tooltip!.style.top = `${y}px`;
    }

    function onLeave(e: MouseEvent) {
      const related = e.relatedTarget as HTMLElement | null;
      if (!related || !activeWrapper?.contains(related)) {
        tooltip!.style.display = 'none';
        activeWrapper = null;
      }
    }

    container.addEventListener('mousemove', onMove);
    container.addEventListener('mouseleave', onLeave);
    return () => {
      container.removeEventListener('mousemove', onMove);
      container.removeEventListener('mouseleave', onLeave);
    };
  });

  $effect(() => {
    if (viewerElement && onViewerReady) {
      onViewerReady(viewerElement);
    }
  });

  async function handleLinkClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    const anchor = target.closest('a');
    if (!anchor) return;

    const href = anchor.getAttribute('href');
    if (!href) return;

    e.preventDefault();

    const resolved = resolveLink(fileState.currentFile, href);

    switch (resolved.kind) {
      case 'anchor': {
        const el = viewerElement?.querySelector(`#${CSS.escape(resolved.id)}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        }
        return;
      }
      case 'url': {
        try {
          await openUrl(resolved.href);
        } catch (err) {
          console.warn('Failed to open URL:', err);
        }
        return;
      }
      case 'local-path': {
        try {
          // Markdown links open in-app on every platform; anything else
          // (images, PDFs, …) goes to the OS default handler.
          if (isMarkdownFile(resolved.path) && onLocalMarkdownOpen) {
            onLocalMarkdownOpen(resolved.path);
          } else {
            await openPath(resolved.path);
          }
        } catch (err) {
          console.warn('Failed to open path:', err);
        }
        return;
      }
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      const target = e.target as HTMLElement;
      if (target.tagName === 'A') {
        handleLinkClick(e as unknown as MouseEvent);
      }
    }
  }

  function handleImageError(e: Event) {
    const img = e.target as HTMLImageElement;
    if (img.tagName !== 'IMG' || img.dataset.broken) return;
    img.dataset.broken = '1';
    if (!img.alt) {
      try {
        const url = new URL(img.src);
        const decoded = decodeURIComponent(url.pathname.split('/').pop() ?? '');
        img.alt = decoded || 'Image not found';
      } catch {
        img.alt = 'Image not found';
      }
    }
    img.removeAttribute('src');
  }

  function ensureImageAlt(node: HTMLElement) {
    const images = node.querySelectorAll('img');
    images.forEach((img) => {
      if (!img.hasAttribute('alt')) {
        img.setAttribute('alt', '');
        img.setAttribute('role', 'presentation');
      } else if (img.getAttribute('alt') === '') {
        img.setAttribute('role', 'presentation');
      }
    });
  }

  /**
   * Make the rendered task-list checkboxes interactive: markdown-it-task-lists
   * emits them `disabled`, which is what exports and print keep (the renderer
   * is shared — see utils/markdown-it-setup.ts), so the viewer enables them on
   * the DOM only. Each input also remembers the state it displays
   * (`data-task-checked`) so the click handler can compare it against the
   * source without depending on when the browser flips the native state.
   */
  function enableTaskCheckboxes(node: HTMLElement) {
    const inputs = node.querySelectorAll<HTMLInputElement>(
      'input.task-list-item-checkbox'
    );
    inputs.forEach((input) => {
      input.disabled = false;
      const label = (input.closest('li')?.textContent ?? '').trim();
      input.setAttribute('aria-label', label || 'Toggle task');
      input.dataset.taskChecked = input.checked ? '1' : '0';
    });
  }

  /** Set a checkbox's native state and the `data-task-checked` mirror. */
  function setCheckboxState(input: HTMLInputElement, checked: boolean) {
    input.checked = checked;
    input.dataset.taskChecked = checked ? '1' : '0';
  }

  /**
   * A checkbox click: flip the task marker on its source line and let the
   * regular render pipeline repaint. The rendered DOM can be staler than the
   * source (150 ms render debounce, renders deferred while the pane is
   * hidden), so the click only applies when the source line is still a task
   * item showing the state the checkbox displayed; otherwise the checkbox is
   * snapped to the source truth and nothing is edited.
   */
  function handleTaskToggleClick(e: MouseEvent): boolean {
    const target = e.target as HTMLElement | null;
    const input = target?.closest?.(
      'input.task-list-item-checkbox'
    ) as HTMLInputElement | null;
    if (!input) return false;

    const li = input.closest('li[data-line]');
    const lineNo = li ? Number(li.getAttribute('data-line')) : NaN;
    const sourceLine = Number.isInteger(lineNo)
      ? (content.split('\n')[lineNo - 1] ?? '')
      : '';
    const marker = parseTaskMarker(sourceLine);
    const displayed = input.dataset.taskChecked === '1';

    if (!marker || marker.checked !== displayed) {
      setCheckboxState(input, marker ? marker.checked : displayed);
      return true;
    }

    setCheckboxState(input, onTaskToggle?.(lineNo) ? !displayed : displayed);
    return true;
  }

  /** Viewer click delegation: task checkboxes first, then links. */
  function handleClick(e: MouseEvent) {
    if (handleTaskToggleClick(e)) return;
    void handleLinkClick(e);
  }

  $effect(() => {
    const el = viewerContentElement;
    void html; // Create dependency on html
    void renderKey; // …and on {#key} DOM swaps (forceRender)
    if (!el) return;
    tick().then(() => {
      if (viewerContentElement) {
        ensureImageAlt(viewerContentElement);
        enableTaskCheckboxes(viewerContentElement);
        // Equation-number fit (pair mode) for the fresh DOM, and re-register
        // the resize watchers on the current math blocks.
        updateMathTagFit(viewerContentElement);
        observeMathTagFit(viewerContentElement);
      }
    });
  });

  function announceCodeCopied(message: string) {
    const seq = ++codeCopyAnnounceSeq;
    codeCopyStatus = '';
    void tick().then(() => {
      if (seq === codeCopyAnnounceSeq) codeCopyStatus = message;
    });
  }

  // Decorate freshly rendered code blocks with Copy controls. The DOM is
  // rebuilt wholesale for each render (including forceRender/theme/pretty),
  // so the previous controller is destroyed before a new one attaches.
  $effect(() => {
    const el = viewerContentElement;
    void html;
    void renderKey;
    const blocks = codeBlocks;
    if (!el) return;
    let cancelled = false;
    const epoch = decorationEpoch;
    let controller: CodeCopyController | null = null;
    tick().then(() => {
      if (
        cancelled ||
        epoch !== decorationEpoch ||
        !viewerContentElement ||
        !el.isConnected
      )
        return;
      controller = attachCodeCopy({
        root: el,
        blocks,
        copyText: (source) => writeText(source),
        announce: announceCodeCopied,
        onCopyError: (_block, error) => {
          toast.error('Failed to copy code', String(error));
        },
      });
      codeCopy = controller;
    });
    return () => {
      cancelled = true;
      controller?.destroy();
      if (codeCopy === controller) codeCopy = null;
    };
  });

  /** Current values of the persisted “Download as PNG” options. */
  function currentImageOptions(): Record<string, unknown> {
    const current: Record<string, unknown> = {};
    for (const group of imageOptionGroups()) {
      for (const opt of group.options) {
        current[opt.id] = OPTION_SETTING[opt.id]?.get() ?? opt.value;
      }
    }
    return current;
  }

  function persistImageOptions(options: Record<string, unknown>) {
    for (const [id, value] of Object.entries(options)) {
      OPTION_SETTING[id]?.set(value);
    }
  }

  function openVisualDownload(request: VisualActionRequest) {
    downloadRequest = request;
    downloadVisual = request.visual;
    downloadInitialOptions = currentImageOptions();
    visualActions?.setDialogOpen(request.visual.id);
  }

  function closeVisualDownload(restoreFocus = true) {
    const request = downloadRequest;
    downloadVisual = null;
    downloadRequest = null;
    visualActions?.setDialogOpen(null);
    if (restoreFocus) request?.button.focus({ preventScroll: true });
  }

  function selectedResolution(options: Record<string, unknown>): 1 | 2 | 3 | 4 {
    const raw = options[IMAGE_RESOLUTION_OPTION_ID];
    return raw === 1 || raw === 2 || raw === 3 || raw === 4 ? raw : 2;
  }

  async function confirmVisualDownload(options: Record<string, unknown>) {
    const request = downloadRequest;
    if (!request) return;
    persistImageOptions(options);
    const resolution = selectedResolution(options);
    const transparent = Boolean(options[IMAGE_TRANSPARENT_BG_OPTION_ID]);
    closeVisualDownload();

    const id = request.visual.id;
    visualActions?.setButtonState(id, 'pending');
    try {
      const { sampleVisualTheme, saveVisualPngFile } = await import(
        '$lib/export/visual-download'
      );
      const colors = sampleVisualTheme(request.block, viewerElement ?? null);
      const outcome = await saveVisualPngFile(
        request.visual,
        { resolution, transparent },
        colors,
      );
      if (outcome) toast.info('PNG saved', outcome.savedPath);
    } catch (error) {
      toast.error(
        'Failed to save PNG',
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      visualActions?.setButtonState(id, 'idle');
    }
  }

  // Decorate freshly rendered block visuals with Download controls. The DOM
  // is rebuilt wholesale for each render, so the previous controller is
  // destroyed before a new one attaches (same contract as code-copy).
  $effect(() => {
    const el = viewerContentElement;
    void html;
    void renderKey;
    const records = visuals;
    if (!el) return;
    let cancelled = false;
    const epoch = decorationEpoch;
    let controller: VisualActionsController | null = null;
    tick().then(() => {
      if (
        cancelled ||
        epoch !== decorationEpoch ||
        !viewerContentElement ||
        !el.isConnected
      )
        return;
      controller = attachVisualActions({
        root: el,
        visuals: records,
        onDownloadRequest: (request) => openVisualDownload(request),
      });
      visualActions = controller;
    });
    return () => {
      cancelled = true;
      controller?.destroy();
      if (visualActions === controller) visualActions = null;
    };
  });

  // The equation-number fit decision compares content widths in one
  // coordinate space, so page zoom cancels out — except through the WebKit
  // zoom floor (see .agents/guides/math-mermaid.md), which can widen
  // script-heavy formulas below ~85%. Re-check on zoom changes; a zoom does
  // not re-render the DOM, and CSS px sizes do not change under page zoom
  // (so the resize watchers never fire for it).
  $effect(() => {
    const el = viewerContentElement;
    void settingsState.zoomLevel;
    if (!el) return;
    updateMathTagFit(el);
  });

  // A frontmatter block with both `name` and `description` is treated as a
  // skill file and rendered as a prominent skill card.
  const isSkill = $derived.by(() => {
    if (!frontmatter) return false;
    return Boolean(frontmatter.name) && Boolean(frontmatter.description);
  });

  // Extra metadata entries beyond the skill-specific fields.
  const extraEntries = $derived.by(() => {
    if (!frontmatter) return [];
    const skip = new Set(['name', 'description']);
    return Object.entries(frontmatter).filter(([k]) => !skip.has(k));
  });

  function formatValue(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }

  export function scrollToTop() {
    if (viewerElement) {
      viewerElement.scrollTop = 0;
    }
  }

  export function getViewerContentElement() {
    return viewerContentElement;
  }

  // Wait for the newest render request and the DOM update caused by it. If a
  // newer request supersedes the one being awaited, follow that request
  // instead of waiting for stale async work to finish.
  export function waitForRender(): Promise<void> {
    return scheduler.waitForRender();
  }

  /**
   * Render the current content now if it is not on screen yet. The render
   * guard defers renders while the pane is hidden (editor-only mode), so
   * callers show the pane first and await this before trusting the DOM.
   * No-ops when the last render already covers the current content.
   */
  export async function ensureRendered(): Promise<void> {
    // Land pending prop changes before judging staleness.
    await tick();
    const theme = viewerState.theme;
    if (content !== lastRenderedContent || theme !== lastRenderedTheme) {
      const major = !hasRenderedOnce || theme !== lastRenderedTheme;
      scheduler.requestRender(makeRenderTask(content, theme), 0, major);
    }
    await scheduler.waitForRender();
  }

  /**
   * Put the remembered document position (`anchor`, see
   * utils/zoom-scroll-anchor.ts) at the viewport middle. The first restore
   * runs synchronously; recreated images load asynchronously and shift the
   * layout, so the anchor is re-asserted once they settle — never yanking
   * the view back if the user scrolled in the meantime (the same contract
   * as forceRender's scroll restore).
   */
  export async function restoreViewportAnchor(
    anchor: ViewportAnchor | null
  ): Promise<void> {
    if (!anchor || !viewerElement) return;
    restoreViewerAnchor(viewerElement, anchor);
    const afterRestore = viewerElement.scrollTop;
    await waitForImages(viewerContentElement);
    if (viewerElement && viewerElement.scrollTop === afterRestore) {
      restoreViewerAnchor(viewerElement, anchor);
    }
  }

  let activeForceRender: Promise<void> | null = null;

  /** Reset `hasRenderedOnce` so the next content change uses 0ms debounce. */
  export function resetRenderState() {
    hasRenderedOnce = false;
  }

  // Re-render the current content immediately (bypassing the debounce) and
  // restore the scroll position afterwards. Used by Reload so that external
  // resources (e.g. dynamic or previously broken images) are re-fetched even
  // when the markdown itself has not changed. Concurrent calls share a single
  // in-flight render.
  export function forceRender(): Promise<void> {
    if (activeForceRender) return activeForceRender;
    // `restoreScrollPosition` does nothing without a viewer element, so
    // there is no case where this has to fall back to a remembered value.
    const savedScrollTop = viewerElement?.scrollTop ?? 0;
    const anchor = captureScrollAnchor(viewerElement, viewerContentElement);
    const currentContent = content;
    const request = scheduler.requestRender(async (generation, clearBusy, raiseBusy) => {
      const result = await renderMarkdown(currentContent, fileState.currentFile, {
        onHeavyRenderWork: heavyWorkOverlay(raiseBusy),
        collectCodeBlocks: true,
        collectVisuals: true,
      });
      if (!scheduler.isCurrent(generation)) return;
      // Detach DOM-wrapping decorations before Svelte replaces {@html}.
      restoreRenderedDecorations();

      // Bumping the key forces the {#key} block around {@html} to destroy and
      // recreate the DOM even when the rendered HTML is identical (Svelte
      // skips the update for an unchanged string). This re-requests external
      // images and retries previously broken ones.
      renderKey += 1;
      html = bustImageCache(result.html, renderKey);
      frontmatter = result.frontmatter;
      codeBlocks = result.codeBlocks ?? [];
      visuals = result.visuals ?? [];
      lastRenderedContent = currentContent;
      lastRenderedTheme = viewerState.theme;
      hasRenderedOnce = true;
      await tick();
      // The DOM is committed: anything that tracks it (find marks) repaints.
      onRendered?.();
      // Reload is a major render: drop the overlay once the refreshed DOM is
      // on screen; scroll restore + image settling continue below.
      clearBusy();
      if (!scheduler.isCurrent(generation)) return;

      // First restore: positions the anchor correctly in the transient layout
      // where freshly recreated images have no dimensions yet.
      restoreScrollPosition(viewerElement, viewerContentElement, anchor, savedScrollTop);
      const scrollAfterRestore = viewerElement?.scrollTop;
      // Recreated images load asynchronously; when they finish, their heights
      // shift the layout above the anchor. Restore again against the settled
      // layout so the view ends up exactly where it was captured.
      await waitForImages(viewerContentElement);
      if (!scheduler.isCurrent(generation)) return;
      // If the user scrolled while images were loading, don't yank the view back.
      if (viewerElement && viewerElement.scrollTop === scrollAfterRestore) {
        restoreScrollPosition(viewerElement, viewerContentElement, anchor, savedScrollTop);
      }
    }, 0, true);
    activeForceRender = request.promise.finally(() => {
      activeForceRender = null;
    });
    return activeForceRender;
  }
</script>

<div class="viewer-wrapper">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="viewer-container"
    role="group"
    aria-label="Markdown view"
    bind:this={viewerElement}
    onclick={handleClick}
    onkeydown={handleKeydown}
  >
    <div class="viewer-content" id="viewer-content" bind:this={viewerContentElement}>
      {#if frontmatter}
        <div class="frontmatter-card" data-line="1">
          {#if isSkill}
            <div class="skill-badge">Skill</div>
            {#if frontmatter.name}
              <div class="skill-name">{frontmatter.name}</div>
            {/if}
            {#if frontmatter.description}
              <p class="skill-description">{frontmatter.description}</p>
            {/if}
            {#if extraEntries.length > 0}
              <dl class="skill-meta">
                {#each extraEntries as [key, value]}
                  <dt>{key}</dt>
                  <dd>{formatValue(value)}</dd>
                {/each}
              </dl>
            {/if}
          {:else}
            <dl class="skill-meta">
              {#each Object.entries(frontmatter) as [key, value]}
                <dt>{key}</dt>
                <dd>{formatValue(value)}</dd>
              {/each}
            </dl>
          {/if}
        </div>
      {/if}
      {#key renderKey}
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html html}
      {/key}
    </div>
  </div>
  {#if loading || scheduler.busy}
    <div class="loading-overlay" class:rendering-overlay={scheduler.busy && !loading} role="presentation">
      <div
        class="loading-overlay-content"
        role={loading ? "alert" : "status"}
        aria-live={loading ? "assertive" : "polite"}
        aria-label={loading ? "Loading document" : "Rendering document"}
      >
        <Spinner />
        <span class="loading-label">{loading ? "Loading…" : "Rendering…"}</span>
      </div>
    </div>
  {/if}
  <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{codeCopyStatus}</div>
  {#if downloadVisual}
    <VisualDownloadDialog
      visual={downloadVisual}
      initialOptions={downloadInitialOptions}
      onCancel={() => closeVisualDownload()}
      onConfirm={confirmVisualDownload}
    />
  {/if}
  <div class="cursor-tooltip" bind:this={tooltipEl}></div>
</div>

<style>
  .viewer-wrapper {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .viewer-container {
    width: 100%;
    height: 100%;
    overflow: auto;
    padding: 16px;
    background: var(--viewer-bg);
    color: var(--text-primary);
  }

  /* .viewer-content and the markdown element styles — including the
     frontmatter-card/skill-* rules — live in src/lib/styles/markdown.css,
     shared with the export pipeline so exported HTML/PDF doesn't drift from
     the in-app look. */

  .cursor-tooltip {
    position: fixed;
    display: none;
    background: var(--bg-primary);
    color: var(--text-primary);
    border: 1px solid var(--border);
    padding: 4px 8px;
    border-radius: var(--radius-xs);
    font-size: 0.8em;
    font-family: var(--font-mono);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
    z-index: var(--z-tooltip);
    box-shadow: var(--shadow-sm);
  }

  .loading-overlay {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10;
    animation: fade-in 120ms ease-out;
    cursor: default;
  }

  /* The re-render overlay ghosts the stale content but stays out of the way:
     the editor, toolbar and viewer scrolling stay usable while a major
     render runs. */
  .loading-overlay.rendering-overlay {
    pointer-events: none;
  }

  .loading-overlay-content {
    display: flex;
    align-items: center;
    gap: 12px;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    padding: 16px 24px;
    animation: slide-up 120ms ease-out;
  }

  .loading-label {
    font-size: 14px;
    color: var(--text-primary);
    user-select: none;
  }
</style>
