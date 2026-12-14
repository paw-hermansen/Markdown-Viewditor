/**
 * Editing the source marker of a task-list checkbox (`- [ ]` ↔ `- [x]`).
 *
 * The viewer renders task checkboxes as `<input type="checkbox">` and lets the
 * user toggle them (see components/Viewer/Viewer.svelte); the edit itself is
 * applied to the markdown source through the editor, exactly as if the user
 * had typed it. This module is the shared source-side logic: it parses the
 * checkbox marker on a source line and flips it.
 *
 * The marker syntax mirrors what `markdown-it-task-lists` actually renders as
 * a checkbox: an optional blockquote prefix, a list bullet (`-`, `*`, `+` or
 * `N.`/`N)`), whitespace, and `[ ]` / `[x]` / `[X]` at the start of the item's
 * first line. Lines that don't match are never touched — a click whose source
 * line no longer parses as a task item is a stale-render signal to the caller.
 */

/** One line's checkbox marker: the state char and its index within the line. */
export interface TaskMarker {
  /** Whether the source marker says the task is done (`[x]` / `[X]`). */
  checked: boolean;
  /** Index of the state character (the one between the brackets). */
  index: number;
}

// Blockquote prefix (`> `, `> > ` …), list bullet, whitespace, then the
// bracket pair at the start of the item's content. Group 1 is everything
// before the state character, group 2 is the state character itself. The
// lookahead requires whitespace after `]` (or end of line), the same
// "followed by whitespace" rule GFM and markdown-it-task-lists use to
// recognize a task marker.
const TASK_MARKER_RE =
  /^((?:[ \t]*>[ \t]?)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+)\[([ xX])\](?=[ \t]|$)/;

/** Parse the checkbox marker at the start of `line`, or null if there is none. */
export function parseTaskMarker(line: string): TaskMarker | null {
  const match = TASK_MARKER_RE.exec(line);
  if (!match) return null;
  return { checked: match[2] !== " ", index: match[1].length + 1 };
}

/**
 * Flip the checkbox marker on `line`. Only the state character between the
 * brackets changes — indentation, bullet style and text are preserved.
 * Checking always writes lowercase `[x]` (GFM convention). Returns null when
 * `line` is not a task-list item, so callers can leave the document alone.
 */
export function toggleTaskMarker(line: string): string | null {
  const marker = parseTaskMarker(line);
  if (!marker) return null;
  return (
    line.slice(0, marker.index) +
    (marker.checked ? " " : "x") +
    line.slice(marker.index + 1)
  );
}
