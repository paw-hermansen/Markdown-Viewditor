<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { markdown } from '@codemirror/lang-markdown';
  import { EditorState, Compartment, Prec, Transaction } from '@codemirror/state';
  import {
    EditorView,
    keymap,
    lineNumbers,
    drawSelection,
    dropCursor,
    crosshairCursor,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    rectangularSelection,
    type ViewUpdate
  } from '@codemirror/view';
  import { history, defaultKeymap, historyKeymap } from '@codemirror/commands';
  import {
    bracketMatching,
    defaultHighlightStyle,
    foldGutter,
    foldKeymap,
    indentOnInput,
    syntaxHighlighting
  } from '@codemirror/language';
  import {
    autocompletion,
    closeBrackets,
    closeBracketsKeymap,
    completionKeymap
  } from '@codemirror/autocomplete';
  import { linter, lintKeymap, setDiagnostics, type Diagnostic } from '@codemirror/lint';
  import { highlightSelectionMatches, selectNextOccurrence } from '@codemirror/search';
  import { updateContent, updateCursorPosition } from '$lib/stores/editor.svelte';
  import { settingsState } from '$lib/stores/settings.svelte';
  import { viewerState } from '$lib/stores/viewer.svelte';
  import { levelState } from '$lib/stores/markdown-levels.svelte';
  import { violationMessage } from '$lib/utils/markdown-levels';
  import { frontmatterZone, frontmatterYamlLinter } from '$lib/utils/editor-frontmatter';
  import { formatMarkdown, formatParagraphAt } from '$lib/utils/markdown-formatter';
  import {
    applyInsertFormatting,
    applyInsertLink,
    applyToggleCode,
    applyToggleItalic,
    applyWrapSelection
  } from '$lib/utils/editor-format';
  import {
    applyFindEdits as applyEditsToView,
    findHighlighter,
    revealMatch as revealMatchInView,
    setFindHighlight as setHighlightEffect,
    type FindEdit
  } from '$lib/utils/editor-find';
  import { toggleTaskMarker } from '$lib/utils/task-toggle';
  import type { FindMatch } from '$lib/utils/find-matches';
  import { getThemeExtension } from '$lib/utils/editor-theme';
  import { getTextMeasurer, getVisibleTextWidth } from '$lib/utils/text-measure';

  interface Props {
    content?: string;
    onContentChange?: (content: string) => void;
  }

  let { content = '', onContentChange }: Props = $props();

  let editorElement: HTMLDivElement;
  let editorView: EditorView | undefined;
  /** The history-free initial state; base for fresh documents in `swapState`. */
  let blankState: EditorState;
  let isUpdatingFromProp = false;
  /**
   * The document's current text, kept in sync with every `docChanged` update
   * (plus `createEditor`/`swapState`, the only non-transaction doc swaps).
   * The content-prop `$effect` below runs on every edit and must stay a
   * pointer-equal no-op there — comparing against this mirror instead of
   * `doc.toString()` removes a second whole-document stringify per keystroke.
   */
  let lastDocText = "";
  let preventNativeFormat: ((e: Event) => void) | undefined;
  let handleKeydown: ((e: KeyboardEvent) => void) | undefined;
  const themeCompartment = new Compartment();
  const lineNumbersCompartment = new Compartment();
  const wordWrapCompartment = new Compartment();
  const selectionMatchCompartment = new Compartment();

  const MAX_DIAGNOSTICS = 100;

  // Shared diagnostics source: used both by the `linter()` extension (which
  // re-runs on doc changes, debounced by CodeMirror) and by the `$effect`
  // below (which dispatches diagnostics directly when the violations list or
  // the level preset changes without a doc edit). `forceLinting` is NOT used
  // because it is a no-op when no lint run is pending
  // (@codemirror/lint's `plugin.force()` early-returns on `this.set === false`).
  function levelLinterSource(view: EditorView): readonly Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    const doc = view.state.doc;
    const level = settingsState.markdownLevel;
    const violations = levelState.violations;
    let count = 0;
    for (const v of violations) {
      for (const lineNum of v.lines) {
        if (count >= MAX_DIAGNOSTICS) return diagnostics;
        if (lineNum < 1 || lineNum > doc.lines) continue;
        const line = doc.line(lineNum);
        diagnostics.push({
          from: line.from,
          to: Math.max(line.to, line.from),
          severity: 'warning',
          message: violationMessage(v, level)
        });
        count++;
      }
    }
    return diagnostics;
  }

  const levelLinter = linter(levelLinterSource);

  /**
   * Mirrors `basicSetup` from the `codemirror` package (which documents that
   * the list is meant to be copied and adjusted), with two changes:
   * `searchKeymap` is gone — find is app-wide and its keys reach the window
   * command registry instead of a CodeMirror panel — and `lineNumbers()` is
   * not here, so the line-numbers compartment can toggle it. Mod-d
   * (selectNextOccurrence) is re-bound below. Keep in sync with `basicSetup`
   * on upgrade.
   */
  const baseExtensions = [
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    selectionMatchCompartment.of(highlightSelectionMatches()),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      ...lintKeymap
    ])
  ];

  function createEditor() {
    if (!editorElement) return;

    const state = EditorState.create({
      doc: content,
      extensions: [
        baseExtensions,
        markdown(),
        levelLinter,
        frontmatterYamlLinter,
        frontmatterZone,
        findHighlighter,
        themeCompartment.of(getThemeExtension()),
        lineNumbersCompartment.of(settingsState.editorLineNumbers ? lineNumbers() : []),
        wordWrapCompartment.of(settingsState.editorWordWrap ? EditorView.lineWrapping : []),
        EditorView.updateListener.of((update: ViewUpdate) => {
          if (update.docChanged) {
            lastDocText = update.state.doc.toString();
            if (!isUpdatingFromProp) {
              updateContent(lastDocText);
              onContentChange?.(lastDocText);
            }
          }
          if (update.docChanged || update.selectionSet) {
            const pos = update.state.selection.main.head;
            const line = update.state.doc.lineAt(pos);
            updateCursorPosition(line.number, pos - line.from);
          }
        }),
        Prec.high(keymap.of([
          {
            key: 'Mod-b',
            run: () => {
              wrapSelection('**', '**');
              return true;
            }
          },
          // Mod-i has no keymap entry on purpose: the capture-phase
          // handleKeydown below owns it (the webview's native
          // select-paragraph command would bypass the keymap entirely).
          {
            key: 'Mod-k',
            run: () => {
              insertLink();
              return true;
            }
          },
          {
            key: 'Mod-Shift-x',
            run: () => {
              wrapSelection('~~', '~~');
              return true;
            }
          },
          {
            key: 'Mod-Shift-m',
            run: () => {
              wrapSelection('==', '==');
              return true;
            }
          },
          {
            key: 'Mod-Shift-h',
            run: () => {
              insertFormatting('heading');
              return true;
            }
          },
          {
            key: 'Mod-Shift-i',
            run: () => {
              insertFormatting('image');
              return true;
            }
          },
          {
            key: 'Mod-e',
            run: () => {
              toggleCode();
              return true;
            }
          },
          // selectNextOccurrence was Mod-d in the removed searchKeymap: it
          // selects text (multi-cursor), not the find UI, so it stays.
          {
            key: 'Mod-d',
            run: selectNextOccurrence,
            preventDefault: true
          },
        ])),
        Prec.high(EditorView.domEventHandlers({
          keydown: (e: KeyboardEvent) => {
            const isMod = e.metaKey || e.ctrlKey;
            if (!isMod || !e.shiftKey) return false;

            if (e.code === 'Digit8') {
              e.preventDefault();
              insertFormatting('bullet');
              return true;
            }
            if (e.code === 'Digit7') {
              e.preventDefault();
              insertFormatting('numbered');
              return true;
            }
            return false;
          }
        })),
        EditorView.theme({
          '&': {
            height: '100%',
            fontSize: settingsState.editorFontSize + 'px'
          },
          '.cm-scroller': {
            fontFamily: settingsState.editorFontFamily,
            lineHeight: '1.6'
          },
          '.cm-content': {
            padding: '16px 0'
          }
        })
      ]
    });

    lastDocText = content;
    blankState = state;
    editorView = new EditorView({
      state,
      parent: editorElement
    });

    preventNativeFormat = (e: Event) => {
      const ie = e as InputEvent;
      if (ie.inputType === 'formatItalic' || ie.inputType === 'formatBold') {
        e.preventDefault();
      }
    };
    editorView.contentDOM.addEventListener('beforeinput', preventNativeFormat);

    // Mod-i lives ONLY here (capture phase), not in the keymap: WebKitGTK
    // and WebView2 treat Ctrl+I as a native select-paragraph command (and
    // Ctrl+B as native bold — see preventNativeFormat) that bypasses
    // CodeMirror's keymap entirely, so this handler intercepts the event on
    // the ancestor first, stops the native command, runs the toggle itself,
    // and re-pins the selection the webview may move below JS. Regression:
    // __tests__/EditorKeyboard.test.ts (Ctrl+I).
    handleKeydown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key !== 'i') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      toggleItalic();
      const after = editorView!.state.selection.main;
      requestAnimationFrame(() => {
        if (!editorView) return;
        const cur = editorView.state.selection.main;
        if (cur.from !== after.from || cur.to !== after.to) {
          editorView.dispatch({ selection: { anchor: after.anchor, head: after.head } });
        }
      });
    };
    editorElement.addEventListener('keydown', handleKeydown, { capture: true });
  }

  $effect(() => {
    void viewerState.theme;
    if (!editorView) return;
    editorView.dispatch({
      effects: themeCompartment.reconfigure(getThemeExtension())
    });
  });

  // Read the reactive settings BEFORE the `editorView` guard. The first
  // effect run can happen before onMount's createEditor, and `editorView` is
  // plain (non-reactive): returning early without reading the settings would
  // leave them untracked, so toggling them at runtime would never re-run
  // this effect (initial creation and tab swaps still read the settings
  // directly, hiding the bug until someone flips a switch mid-session).
  // Read the reactive settings BEFORE the `editorView` guard: the first effect
  // run can happen before onMount's createEditor, and `editorView` is plain
  // (non-reactive). Returning early without reading them would leave the
  // settings untracked, so toggling at runtime would never re-run the effect.
  $effect(() => {
    const showLineNumbers = settingsState.editorLineNumbers;
    if (!editorView) return;
    editorView.dispatch({
      effects: lineNumbersCompartment.reconfigure(showLineNumbers ? lineNumbers() : [])
    });
  });

  $effect(() => {
    const wordWrap = settingsState.editorWordWrap;
    if (!editorView) return;
    editorView.dispatch({
      effects: wordWrapCompartment.reconfigure(wordWrap ? EditorView.lineWrapping : [])
    });
  });

  $effect(() => {
    // Re-apply diagnostics whenever the violations list or the level preset
    // changes. We dispatch `setDiagnostics` directly rather than calling
    // `forceLinting`, because the latter is a no-op when no lint run is
    // pending — and a level change doesn't touch the doc, so no run is.
    void levelState.violations;
    void settingsState.markdownLevel;
    if (!editorView) return;
    editorView.dispatch(
      setDiagnostics(editorView.state, levelLinterSource(editorView)),
    );
  });

  // Thin wrappers over the extracted formatting engine
  // ($lib/utils/editor-format), which owns the text transforms and the
  // dispatch. Each reads the current selection, runs the pure edit and
  // dispatches it (+ focus), exactly as the inlined versions did.
  function wrapSelection(before: string, after: string) {
    if (editorView) applyWrapSelection(editorView, before, after);
  }

  function toggleItalic() {
    if (editorView) applyToggleItalic(editorView);
  }

  function insertLink() {
    if (editorView) applyInsertLink(editorView);
  }

  function toggleCode() {
    if (editorView) applyToggleCode(editorView);
  }

  function insertFormatting(format: string) {
    if (editorView) applyInsertFormatting(editorView, format);
  }

  /**
   * Replace the whole document when it differs from `newContent`, guarding
   * the update listener with `isUpdatingFromProp` and restoring (or
   * resetting) the scroll afterwards. Shared by the content-prop `$effect`
   * below (the safety net for store writes not paired with `setContent`)
   * and by `setContent` itself, so the whole-doc replace + guard + scroll
   * handling exist exactly once.
   *
   * The comparison runs against the `lastDocText` mirror rather than a fresh
   * `doc.toString()`: the `$effect` fires on every edit (the store writes the
   * very string the updateListener produced), and that must stay a
   * pointer-equal no-op instead of stringifying the document per keystroke.
   */
  function applyContent(newContent: string, preserveScroll: boolean) {
    if (!editorView) return;
    if (newContent === lastDocText) return;
    const savedHead = editorView.state.selection.main.head;
    const savedScrollTop = editorView.scrollDOM.scrollTop;
    isUpdatingFromProp = true;
    editorView.dispatch({
      changes: { from: 0, to: editorView.state.doc.length, insert: newContent },
      selection: { anchor: Math.min(savedHead, newContent.length) }
    });
    if (preserveScroll) {
      // CodeMirror updates the content height on its own rAF measure cycle,
      // not synchronously. On WebView2 (Chromium), scrollHeight is still ~0 at
      // this point, so an immediate scrollTop assignment gets clamped to 0 and
      // the editor jumps to the top on reload. Restore after two rAFs so the
      // new layout has been measured and the scroll range is non-zero.
      requestAnimationFrame(() => {
        if (!editorView) return;
        editorView.scrollDOM.scrollTop = savedScrollTop;
        requestAnimationFrame(() => {
          if (!editorView) return;
          editorView.scrollDOM.scrollTop = savedScrollTop;
        });
      });
    } else {
      requestAnimationFrame(() => {
        if (!editorView) return;
        editorView.scrollDOM.scrollTop = 0;
      });
    }
    isUpdatingFromProp = false;
  }

  $effect(() => {
    // Safety net for unpaired `editorState.content` writes (every
    // `setContent` call writes the store first, so this no-ops for those).
    applyContent(content, true);
  });

  onMount(() => {
    createEditor();
  });

  onDestroy(() => {
    if (editorView) {
      if (preventNativeFormat) {
        editorView.contentDOM.removeEventListener('beforeinput', preventNativeFormat);
      }
      editorView.destroy();
    }
    if (handleKeydown) {
      editorElement.removeEventListener('keydown', handleKeydown, { capture: true });
    }
  });

  export function setContent(newContent: string, preserveScroll = true) {
    applyContent(newContent, preserveScroll);
  }

  /**
   * Swap documents on a tab switch: install `next` (or, when absent or stale,
   * a fresh history-free state holding `doc`) and return the outgoing state,
   * so each tab keeps its own undo history and selection. `centerCursor:
   * false` skips the cursor-centering scroll — the caller restores a
   * remembered scroll position instead (see utils/zoom-scroll-anchor.ts).
   */
  export function swapState(
    doc: string,
    next?: EditorState,
    opts?: { centerCursor?: boolean },
  ): EditorState | undefined {
    if (!editorView) return undefined;
    const prev = editorView.state;
    editorView.setState(
      next && next.doc.toString() === doc
        ? next
        : blankState.update({
            changes: { from: 0, to: blankState.doc.length, insert: doc },
            annotations: Transaction.addToHistory.of(false)
          }).state
    );
    // `setState` swaps the document outside a user transaction, so keep the
    // mirror in step here too (the updateListener covers every other path).
    lastDocText = doc;
    // The compartments may have been reconfigured while the tab was parked.
    editorView.dispatch({
      effects: [
        themeCompartment.reconfigure(getThemeExtension()),
        lineNumbersCompartment.reconfigure(settingsState.editorLineNumbers ? lineNumbers() : []),
        wordWrapCompartment.reconfigure(settingsState.editorWordWrap ? EditorView.lineWrapping : []),
        ...(opts?.centerCursor === false
          ? []
          : [EditorView.scrollIntoView(editorView.state.selection.main.head, { y: 'center' })])
      ]
    });
    return prev;
  }

  export function formatDocument() {
    if (!editorView) return;

    const contentWidth = getVisibleTextWidth(editorView);
    if (contentWidth <= 0) return;

    const { from, to } = editorView.state.selection.main;
    const hasSelection = from !== to;

    let targetFrom: number;
    let targetTo: number;
    let original: string;

    if (hasSelection) {
      const startLine = editorView.state.doc.lineAt(from);
      const endLine = editorView.state.doc.lineAt(to);
      targetFrom = startLine.from;
      targetTo = endLine.to;
      original = editorView.state.sliceDoc(targetFrom, targetTo);
    } else {
      targetFrom = 0;
      targetTo = editorView.state.doc.length;
      original = editorView.state.sliceDoc(targetFrom, targetTo);
    }

    if (!original.trim()) return;

    const textProbe = getTextMeasurer(editorView);
    if (!textProbe) return;

    try {
      const formatted = formatMarkdown(original, contentWidth - 1, textProbe.measure);
      if (formatted === original) return;

      editorView.dispatch({
        changes: { from: targetFrom, to: targetTo, insert: formatted },
      });
      editorView.focus();
    } finally {
      textProbe.destroy();
    }
  }

  /**
   * Format only the prose paragraph containing the cursor (the selection
   * head when a selection exists). Silent no-op when the cursor is not in a
   * paragraph — blank line, heading, code fence, table, etc.
   */
  export function formatParagraph() {
    if (!editorView) return;

    const contentWidth = getVisibleTextWidth(editorView);
    if (contentWidth <= 0) return;

    const head = editorView.state.selection.main.head;
    const line = editorView.state.doc.lineAt(head);
    const content = editorView.state.doc.toString();

    const textProbe = getTextMeasurer(editorView);
    if (!textProbe) return;

    try {
      const result = formatParagraphAt(
        content,
        line.number - 1,
        contentWidth - 1,
        textProbe.measure,
      );
      if (!result || result.text === content.slice(result.from, result.to)) return;

      editorView.dispatch({
        changes: { from: result.from, to: result.to, insert: result.text },
      });
      editorView.focus();
    } finally {
      textProbe.destroy();
    }
  }

  /**
   * Paint the shared find matches (find-matches.ts) as editor marks. The
   * editor visualizes the list; it never searches on its own.
   */
  export function setFindHighlight(matches: FindMatch[], activeIndex: number) {
    if (!editorView) return;
    editorView.dispatch({
      effects: [
        setHighlightEffect.of({ matches, activeIndex }),
        // Selection-match highlighting tints other occurrences of the
        // selected text with its own green — which, while the active match
        // is selected, is every find match, painted over the find colors.
        // Find already highlights each occurrence, so drop the layer while
        // the find marks are up.
        selectionMatchCompartment.reconfigure(
          matches.length > 0 ? [] : highlightSelectionMatches()
        )
      ]
    });
  }

  /** Select and center a match from the shared list. */
  export function revealMatch(match: FindMatch) {
    if (!editorView) return;
    revealMatchInView(editorView, match);
  }

  /**
   * Apply replace edits computed from the matches' expanded spans — one
   * transaction, so one undo step covers Replace All.
   */
  export function applyFindEdits(edits: readonly FindEdit[]) {
    if (!editorView) return;
    applyEditsToView(editorView, edits);
  }

  /**
   * Toggle the task-list checkbox on 1-based source line `line` — the edit a
   * click on a viewer checkbox stands for (Viewer's task toggle). One
   * transaction, so one undo step, and the updateListener marks the document
   * dirty exactly like a typed edit. Returns false when the line holds no
   * task marker: the viewer already guards against stale renders (see
   * task-toggle.ts), so that is the second tripwire — and the caller snaps
   * the checkbox back.
   */
  export function toggleTaskAtLine(line: number): boolean {
    if (!editorView) return false;
    const doc = editorView.state.doc;
    if (!Number.isInteger(line) || line < 1 || line > doc.lines) return false;
    const docLine = doc.line(line);
    const toggled = toggleTaskMarker(docLine.text);
    if (toggled === null) return false;
    editorView.dispatch({
      changes: { from: docLine.from, to: docLine.to, insert: toggled }
    });
    return true;
  }

  export function getEditorView() {
    return editorView;
  }

  export { insertFormatting };
</script>

<div class="editor-container" bind:this={editorElement}></div>

<style>
  .editor-container {
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .editor-container :global(.cm-editor) {
    height: 100%;
    background: var(--viewer-bg);
  }

  .editor-container :global(.cm-scroller) {
    overflow: auto;
  }

  /* Frontmatter zone (utils/editor-frontmatter.ts): a quiet metadata block,
     echoing the viewer's frontmatter card. Theme variables only, so it reads
     in both skins and under custom themes; the left rail is an inset shadow
     so the text does not shift away from the gutter. */
  .editor-container :global(.cm-line.mv-frontmatter-zone) {
    background: var(--bg-secondary);
    box-shadow: inset 0.2em 0 0 var(--accent);
  }
</style>
