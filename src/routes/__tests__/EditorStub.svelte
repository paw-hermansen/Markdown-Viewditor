<script lang="ts" module>
  /**
   * Call log shared with the page tests: the imperative `bind:this` API of
   * the real Editor (see components/Editor/Editor.svelte), recorded instead
   * of implemented. `getEditorView()` returns undefined, so viewport-anchor
   * capture at the page level falls back to the viewer stub.
   */
  export const editorStub = {
    calls: [] as Array<{ name: string; args: unknown[] }>,
  };

  export function resetEditorStub(): void {
    editorStub.calls.length = 0;
  }
</script>

<script lang="ts">
  import type { EditorState } from "@codemirror/state";

  export function swapState(
    doc: string,
    next?: EditorState,
    opts?: { centerCursor?: boolean },
  ): EditorState | undefined {
    editorStub.calls.push({ name: "swapState", args: [doc, next, opts] });
    return undefined;
  }

  export function setContent(newContent: string, preserveScroll = true): void {
    editorStub.calls.push({
      name: "setContent",
      args: [newContent, preserveScroll],
    });
  }

  export function getEditorView(): undefined {
    return undefined;
  }

  export function setFindHighlight(
    matches: unknown[],
    activeIndex: number,
  ): void {
    editorStub.calls.push({
      name: "setFindHighlight",
      args: [matches, activeIndex],
    });
  }

  export function revealMatch(match: unknown): void {
    editorStub.calls.push({ name: "revealMatch", args: [match] });
  }

  export function applyFindEdits(edits: unknown[]): void {
    editorStub.calls.push({ name: "applyFindEdits", args: [edits] });
  }

  export function toggleTaskAtLine(line: number): boolean {
    editorStub.calls.push({ name: "toggleTaskAtLine", args: [line] });
    return true;
  }

  export function insertFormatting(): void {}
  export function formatDocument(): void {}
  export function formatParagraph(): void {}
</script>

<div class="editor-stub"></div>
