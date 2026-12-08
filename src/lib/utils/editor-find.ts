/**
 * CodeMirror side of app-wide find: the editor paints the shared match list
 * (find-matches.ts) as decorations and applies the shared replace spans.
 * The editor never computes matches itself, so Edit / Split / Viewer always
 * agree — this is only a visualizer and an edit executor.
 *
 * Replaces @codemirror/search's panel + searchKeymap: the search UI is
 * app-wide (see the Find bar), and its keys reach the window-level command
 * registry instead of a CodeMirror panel.
 */
import {
  EditorSelection,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

import type { FindMatch } from "./find-matches";

export interface FindHighlight {
  matches: FindMatch[];
  /** Index into `matches` of the current match, or -1. */
  activeIndex: number;
}

export interface FindEdit {
  from: number;
  to: number;
  insert: string;
}

/** Feed the shared match list to the editor. */
export const setFindHighlight = StateEffect.define<FindHighlight>();

const hitMark = Decoration.mark({ class: "cm-find-hit" });
const activeMark = Decoration.mark({
  class: "cm-find-hit cm-find-hit-active",
});

function buildDecorations(highlight: FindHighlight): DecorationSet {
  const ranges = [];
  for (let i = 0; i < highlight.matches.length; i++) {
    const match = highlight.matches[i];
    // Mark the replace span: what the chip shows and Replace overwrites.
    if (match.expandTo <= match.expandFrom) continue;
    ranges.push(
      (i === highlight.activeIndex ? activeMark : hitMark).range(
        match.expandFrom,
        match.expandTo,
      ),
    );
  }
  return Decoration.set(ranges, true);
}

/**
 * Decorations for find marks. Marks are mapped through doc changes, so they
 * stay put while the user types; the caller re-feeds the match list on its
 * next (debounced) search pass.
 */
export const findHighlighter: Extension = [
  StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(value, tr) {
      let next = value.map(tr.changes);
      for (const effect of tr.effects) {
        if (effect.is(setFindHighlight)) {
          next = buildDecorations(effect.value);
        }
      }
      return next;
    },
    provide: (field) => EditorView.decorations.from(field),
  }),
  EditorView.baseTheme({
    ".cm-find-hit": { backgroundColor: "var(--find-hit-bg)" },
    ".cm-find-hit-active": { backgroundColor: "var(--find-hit-active-bg)" },
  }),
];

/**
 * Select a match and center it in the editor. The selection covers the
 * replace span — the marked region — so typing over it behaves exactly like
 * clicking Replace.
 */
export function revealMatch(view: EditorView, match: FindMatch): void {
  view.dispatch({
    selection: { anchor: match.expandFrom, head: match.expandTo },
    effects: EditorView.scrollIntoView(
      EditorSelection.range(match.expandFrom, match.expandTo),
      { y: "center" },
    ),
  });
}

/**
 * Apply replace edits in one transaction (one undo step), as computed from
 * the matches' expanded spans (find-matches.ts `expandSpan`).
 */
export function applyFindEdits(
  view: EditorView,
  edits: readonly FindEdit[],
): void {
  if (edits.length === 0) return;
  const changes = [...edits].sort((x, y) => x.from - y.from || x.to - y.to);
  view.dispatch({ changes, userEvent: "input.replace" });
}
