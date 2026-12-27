/**
 * App-wide find session for the active document.
 *
 * One match list over the markdown source (find-matches.ts via
 * visible-projection.ts) drives every view mode: Edit highlights it in the
 * editor, Split in both panes, the Viewer paints what it can show and marks
 * the rest. The session (query, options, replace text) is UI state, not
 * per-document state — it survives tab switches and re-runs against the
 * newly active document.
 *
 * The store is DOM-free: the page registers a {@link FindExecutor} that
 * paints and edits the panes, and {@link startFindWatcher} (started from
 * `+page.svelte`) owns the `$effect.root` that recomputes matches when the
 * document or the query changes. Searches are debounced and
 * generation-guarded, so a slow parse can never overwrite a newer result.
 */
import { expandReplacement, findMatches } from "$lib/utils/find-matches";
import type { FindMatch, FindResult } from "$lib/utils/find-matches";
import type { FindEdit } from "$lib/utils/editor-find";
import { projectVisible } from "$lib/utils/visible-projection";
import type { VisibleProjection } from "$lib/utils/visible-projection";
import { settingsState } from "$lib/stores/settings.svelte";
import { editorState } from "$lib/stores/editor.svelte";

/** How the panes show the session; implemented by the page. */
export interface FindExecutor {
  /** Paint the shared match list in the panes (clear with `[]`, -1). */
  highlight(matches: FindMatch[], activeIndex: number): void;
  /** Scroll and select the active match in the panes. */
  reveal(match: FindMatch): void;
  /** Apply replace edits — one transaction, one undo step. */
  applyEdits(edits: FindEdit[]): void;
}

export interface FindSession {
  open: boolean;
  query: string;
  replaceQuery: string;
  showReplace: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
  /** All matches in source order; identical in every view mode. */
  matches: FindMatch[];
  /** Index of the current match into `matches`, or -1. */
  activeIndex: number;
  /** Set when `regexp` is on and the query is not a valid pattern. */
  invalidRegex: string | undefined;
  searching: boolean;
  /** Field the Find bar should focus when `focusToken` changes. */
  focusField: "query" | "replace";
  focusToken: number;
}

export const findState = $state<FindSession>({
  open: false,
  query: "",
  replaceQuery: "",
  showReplace: false,
  caseSensitive: false,
  wholeWord: false,
  regexp: false,
  matches: [],
  activeIndex: -1,
  invalidRegex: undefined,
  searching: false,
  focusField: "query",
  focusToken: 0,
});

const DEBOUNCE_MS = 120;

let executor: FindExecutor | null = null;
/** Projection of the last search; the Viewer painter maps through it. */
let projection: VisibleProjection | null = null;
/** The source the last search was computed against (offsets are its own). */
let searchedSource = "";
let generation = 0;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let queuedReveal = true;
/** Resolve the next search's active match to the first at/after this. */
let selectFrom: number | null = null;
/** A replace is in flight: its content change should reveal the next match. */
let revealOnContentChange = false;

export function registerFindExecutor(exec: FindExecutor | null): void {
  executor = exec;
}

/**
 * Reset the whole session to its initial state. The replace bookkeeping
 * (`selectFrom`, `revealOnContentChange`) is module state that outlives a
 * close, so tests and any future "clear session" must reset it too.
 */
export function resetFindSession(): void {
  findState.open = false;
  findState.query = "";
  findState.replaceQuery = "";
  findState.showReplace = false;
  findState.caseSensitive = false;
  findState.wholeWord = false;
  findState.regexp = false;
  findState.matches = [];
  findState.activeIndex = -1;
  findState.invalidRegex = undefined;
  findState.searching = false;
  selectFrom = null;
  revealOnContentChange = false;
}

/**
 * The visible projection the last search was computed from. The Viewer
 * painter (phase 4) maps matches to rendered text through it.
 */
export function getFindProjection(): VisibleProjection | null {
  return projection;
}

/** The source the last search's match offsets refer to. */
export function getFindSource(): string {
  return searchedSource;
}

function resolveActive(matches: FindMatch[], previousFrom: number): number {
  if (matches.length === 0) return -1;
  if (selectFrom !== null) {
    const from = selectFrom;
    selectFrom = null;
    const idx = matches.findIndex((m) => m.from >= from);
    return idx === -1 ? 0 : idx;
  }
  if (previousFrom < 0) return 0;
  const exact = matches.findIndex((m) => m.from === previousFrom);
  if (exact !== -1) return exact;
  const next = matches.findIndex((m) => m.from > previousFrom);
  return next === -1 ? 0 : next;
}

async function computeSearch(): Promise<{
  source: string;
  projection: VisibleProjection;
  result: FindResult;
}> {
  const source = editorState.content;
  const projection = await projectVisible(source, settingsState.prettySymbols);
  const result = findMatches(source, projection, findState.query, {
    caseSensitive: findState.caseSensitive,
    wholeWord: findState.wholeWord,
    regexp: findState.regexp,
  });
  return { source, projection, result };
}

function publishSearch(
  source: string,
  built: VisibleProjection,
  result: FindResult,
  reveal: boolean,
): void {
  const previousFrom = findState.matches[findState.activeIndex]?.from ?? -1;
  searchedSource = source;
  projection = built;
  findState.matches = result.matches;
  findState.invalidRegex = result.invalidRegex;
  findState.activeIndex = resolveActive(result.matches, previousFrom);
  findState.searching = false;
  executor?.highlight(findState.matches, findState.activeIndex);
  if (reveal) {
    const active = findState.matches[findState.activeIndex];
    if (active) executor?.reveal(active);
  }
}

async function runSearch(reveal: boolean): Promise<void> {
  const gen = ++generation;
  findState.searching = true;
  const { source, projection, result } = await computeSearch();
  if (gen !== generation) return;
  publishSearch(source, projection, result, reveal);
}

function scheduleSearch(reveal: boolean): void {
  queuedReveal = reveal;
  if (debounceTimer !== null) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void runSearch(queuedReveal);
  }, DEBOUNCE_MS);
}

/** Run the pending search immediately (find bar Enter, tests). */
export function searchNow(): Promise<void> {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  return runSearch(queuedReveal);
}

export function openFind(
  opts: { replace?: boolean; seed?: string } = {},
): void {
  findState.open = true;
  // The replace row follows how the bar was opened: Ctrl+F is search-only,
  // Ctrl+H includes it. Query and replace text are kept either way.
  findState.showReplace = opts.replace === true;
  if (opts.seed !== undefined) findState.query = opts.seed;
  findState.focusField = opts.replace ? "replace" : "query";
  findState.focusToken += 1;
  scheduleSearch(true);
}

export function closeFind(): void {
  if (!findState.open) return;
  findState.open = false;
  executor?.highlight([], -1);
}

/** Mod-H: open with the replace row, or toggle the row on an open bar. */
export function toggleReplace(): void {
  if (!findState.open) {
    openFind({ replace: true });
    return;
  }
  findState.showReplace = !findState.showReplace;
  findState.focusField = findState.showReplace ? "replace" : "query";
  findState.focusToken += 1;
}

export function setOption(
  key: "caseSensitive" | "wholeWord" | "regexp",
  value: boolean,
): void {
  findState[key] = value;
  scheduleSearch(true);
}

function revealActive(): void {
  executor?.highlight(findState.matches, findState.activeIndex);
  const active = findState.matches[findState.activeIndex];
  if (active) executor?.reveal(active);
}

export function findNext(): void {
  if (!findState.open) {
    openFind();
    return;
  }
  if (findState.matches.length === 0) {
    if (findState.query) void searchNow();
    return;
  }
  findState.activeIndex =
    (findState.activeIndex + 1) % findState.matches.length;
  revealActive();
}

export function findPrev(): void {
  if (!findState.open) {
    openFind();
    return;
  }
  if (findState.matches.length === 0) {
    if (findState.query) void searchNow();
    return;
  }
  findState.activeIndex =
    (findState.activeIndex - 1 + findState.matches.length) %
    findState.matches.length;
  revealActive();
}

/**
 * Build the edit batch for Replace All: every match over its expanded span
 * (find-matches.ts `expandSpan`), one list = one undo step. Expanded spans
 * can overlap (a replace that consumes formatting); only the earlier one is
 * replaced and the colliding match is left for the user.
 */
export function buildReplaceAllEdits(
  matches: readonly FindMatch[],
  replaceQuery: string,
): FindEdit[] {
  const edits: FindEdit[] = [];
  let lastTo = -1;
  for (const match of [...matches].sort(
    (x, y) => x.expandFrom - y.expandFrom,
  )) {
    if (match.expandFrom < lastTo) continue;
    lastTo = match.expandTo;
    edits.push({
      from: match.expandFrom,
      to: match.expandTo,
      insert: expandReplacement(replaceQuery, match.captures),
    });
  }
  return edits;
}

/**
 * Replaces chain and always compute against the live document. The store's
 * match list goes stale the moment an edit lands (the re-search is
 * debounced), so a second click inside that window would otherwise edit at
 * the pre-replace offsets — eating the text that shifted. With fresh offsets
 * each click steps through the matches in order, however fast they come.
 */
let replaceChain: Promise<void> = Promise.resolve();

function enqueueReplace(task: () => Promise<void>): Promise<void> {
  replaceChain = replaceChain.then(task).catch(() => undefined);
  return replaceChain;
}

async function doReplaceActive(): Promise<void> {
  if (!executor) return;
  const { source, projection: built, result } = await computeSearch();
  publishSearch(source, built, result, false);
  const match = findState.matches[findState.activeIndex];
  if (!match) return;
  const insert = expandReplacement(findState.replaceQuery, match.captures);
  selectFrom = match.expandFrom + insert.length;
  revealOnContentChange = true;
  executor.applyEdits([{ from: match.expandFrom, to: match.expandTo, insert }]);
}

async function doReplaceAll(): Promise<void> {
  if (!executor) return;
  const { source, projection: built, result } = await computeSearch();
  publishSearch(source, built, result, false);
  const edits = buildReplaceAllEdits(findState.matches, findState.replaceQuery);
  if (edits.length === 0) return;
  selectFrom = null;
  revealOnContentChange = false;
  executor.applyEdits(edits);
}

/** Replace the active match and move on. Safe to fire repeatedly. */
export function replaceActive(): Promise<void> {
  return enqueueReplace(doReplaceActive);
}

/** Replace every match in one undo step. */
export function replaceAll(): Promise<void> {
  return enqueueReplace(doReplaceAll);
}

/**
 * Recompute matches when the document or the session changes. Started from
 * `+page.svelte` so the `$effect.root` runs in a component context (browser
 * only); returns a cleanup function. A query or option change reveals the
 * active match (as-you-type); a content change keeps the panes where they
 * are — except right after a replace, which reveals the next match.
 */
export function startFindWatcher(): () => void {
  let lastQuery = findState.query;
  let lastOptions = "";
  let lastContent = editorState.content;
  return $effect.root(() => {
    $effect(() => {
      const open = findState.open;
      const query = findState.query;
      const options = `${findState.caseSensitive}|${findState.wholeWord}|${findState.regexp}`;
      const content = editorState.content;
      if (!open) return;
      const queryChanged = query !== lastQuery || options !== lastOptions;
      const contentChanged = content !== lastContent;
      lastQuery = query;
      lastOptions = options;
      lastContent = content;
      if (queryChanged) {
        scheduleSearch(true);
        return;
      }
      if (contentChanged) {
        scheduleSearch(revealOnContentChange);
        revealOnContentChange = false;
      }
    });
  });
}
