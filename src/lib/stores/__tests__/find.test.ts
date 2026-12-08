// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildReplaceAllEdits,
  closeFind,
  findNext,
  findPrev,
  findState,
  openFind,
  registerFindExecutor,
  resetFindSession,
  replaceActive,
  replaceAll,
  searchNow,
  setOption,
  startFindWatcher,
  toggleReplace,
  type FindExecutor,
} from "$lib/stores/find.svelte";
import { editorState, updateContent } from "$lib/stores/editor.svelte";
import type { FindEdit } from "$lib/utils/editor-find";
import type { FindMatch } from "$lib/utils/find-matches";

function fakeExecutor() {
  const highlights: Array<{ matches: FindMatch[]; activeIndex: number }> = [];
  const reveals: FindMatch[] = [];
  const edits: FindEdit[][] = [];
  let auto = false;
  const applyEdit = (batch: FindEdit[]): void => {
    edits.push([...batch]);
    if (!auto) return;
    let content = editorState.content;
    for (const e of [...batch].sort((x, y) => y.from - x.from)) {
      content = content.slice(0, e.from) + e.insert + content.slice(e.to);
    }
    updateContent(content);
  };
  const executor: FindExecutor = {
    highlight: (matches, activeIndex) =>
      highlights.push({ matches, activeIndex }),
    reveal: (match) => reveals.push(match),
    applyEdits: applyEdit,
  };
  return {
    executor,
    highlights,
    reveals,
    edits,
    applyEdit,
    autoApply: () => {
      auto = true;
    },
    content: () => editorState.content,
  };
}

function injectedMatch(
  from: number,
  to: number,
  expand: [number, number],
): FindMatch {
  return {
    from,
    to,
    expandFrom: expand[0],
    expandTo: expand[1],
    kind: "text",
    line: 1,
  };
}

describe("find session", () => {
  let harness: ReturnType<typeof fakeExecutor>;

  beforeEach(() => {
    harness = fakeExecutor();
    registerFindExecutor(harness.executor);
    resetFindSession();
  });

  it("computes one match list (the 'some words' case)", async () => {
    updateContent("**some** ~~words~~");
    openFind({ seed: "some words" });
    await searchNow();

    expect(findState.matches).toHaveLength(1);
    expect(findState.matches[0].kind).toBe("text");
    expect([findState.matches[0].from, findState.matches[0].to]).toEqual([
      2, 16,
    ]);
    expect(findState.activeIndex).toBe(0);
    expect(harness.highlights.at(-1)?.matches).toHaveLength(1);
    expect(harness.reveals.at(-1)?.from).toBe(2);
  });

  it("findNext/findPrev wrap through the list and reveal", async () => {
    updateContent("alpha beta alpha");
    openFind({ seed: "alpha" });
    await searchNow();
    expect(findState.activeIndex).toBe(0);

    findNext();
    expect(findState.activeIndex).toBe(1);
    expect(harness.reveals.at(-1)?.from).toBe(11);

    findNext(); // wraps forward
    expect(findState.activeIndex).toBe(0);
    findPrev(); // wraps backward
    expect(findState.activeIndex).toBe(1);
  });

  it("replaces at live offsets even when the match list is stale", async () => {
    updateContent("alpha alpha alpha");
    openFind({ seed: "alpha", replace: true });
    findState.replaceQuery = "other text"; // longer: the document grows
    await searchNow();

    await replaceActive();
    updateContent("other text alpha alpha"); // the page applies the edit
    // A second click lands before the debounced re-search commits: the
    // list in the store still describes the pre-replace document.
    expect(findState.matches[0].from).toBe(0);

    await replaceActive();

    // The edit must target the live document's second match…
    expect(harness.edits[1]).toEqual([
      { from: 11, to: 16, insert: "other text" },
    ]);
    // …not the stale span, which would eat the text in between.
    expect(harness.edits[1][0].from).toBeGreaterThan(10);
  });

  it("rapid replaces step through the matches in order", async () => {
    updateContent("alpha alpha alpha");
    openFind({ seed: "alpha", replace: true });
    findState.replaceQuery = "X";
    await searchNow();

    // Two clicks in flight at once; the fake executor applies each edit to
    // the document like the editor does.
    harness.autoApply();
    await Promise.all([replaceActive(), replaceActive()]);

    expect(harness.edits.map((b) => b[0].from)).toEqual([0, 2]);
    expect(harness.content()).toBe("X X alpha");
  });

  it("replaceActive writes over the expanded span and moves on", async () => {
    updateContent("alpha alpha alpha");
    openFind({ seed: "alpha", replace: true });
    findState.replaceQuery = "x";
    await searchNow();
    await replaceActive();

    expect(harness.edits).toHaveLength(1);
    expect(harness.edits[0][0]).toEqual({ from: 0, to: 5, insert: "x" });

    // The page applies the edit; the follow-up search lands on the next.
    updateContent("x alpha alpha");
    await searchNow();
    expect(findState.matches[findState.activeIndex].from).toBe(2);
  });

  it("replaceActive expands $-templates from regex captures", async () => {
    updateContent("2026-12-07");
    openFind({ seed: "(\\d+)-(\\d+)-(\\d+)", replace: true });
    findState.replaceQuery = "$3/$2/$1";
    setOption("regexp", true);
    await searchNow();
    await replaceActive();

    expect(harness.edits[0][0]).toEqual({
      from: 0,
      to: 10,
      insert: "07/12/2026",
    });
  });

  it("replaceAll sends one batch of non-overlapping edits", async () => {
    updateContent("alpha beta alpha");
    openFind({ seed: "alpha", replace: true });
    findState.replaceQuery = "omega";
    await searchNow();
    await replaceAll();

    expect(harness.edits).toHaveLength(1);
    expect(harness.edits[0]).toEqual([
      { from: 0, to: 5, insert: "omega" },
      { from: 11, to: 16, insert: "omega" },
    ]);
  });

  it("replaceAll leaves colliding replace spans to the user", () => {
    // Two matches whose expanded spans overlap (a replace that consumes
    // formatting): only the earlier one is replaced.
    const edits = buildReplaceAllEdits(
      [injectedMatch(2, 7, [0, 7]), injectedMatch(6, 9, [6, 9])],
      "X",
    );
    expect(edits).toEqual([{ from: 0, to: 7, insert: "X" }]);
  });

  it("closeFind clears the marks", async () => {
    updateContent("alpha beta");
    openFind({ seed: "alpha" });
    await searchNow();
    closeFind();

    expect(findState.open).toBe(false);
    expect(harness.highlights.at(-1)).toEqual({
      matches: [],
      activeIndex: -1,
    });
  });

  it("reports invalid regex patterns instead of matching", async () => {
    updateContent("alpha");
    openFind({ seed: "(" });
    setOption("regexp", true);
    await searchNow();

    expect(findState.matches).toHaveLength(0);
    expect(findState.invalidRegex).toBeTruthy();
  });

  it("the replace row follows how the bar is opened and Ctrl+H", () => {
    toggleReplace(); // closed: opens with the row
    expect(findState.open).toBe(true);
    expect(findState.showReplace).toBe(true);

    toggleReplace(); // open: removes it again
    expect(findState.showReplace).toBe(false);
    toggleReplace(); // and brings it back
    expect(findState.showReplace).toBe(true);

    closeFind();
    openFind(); // Ctrl+F: search only, whatever was shown before
    expect(findState.showReplace).toBe(false);
    openFind({ replace: true }); // Ctrl+H: with the row
    expect(findState.showReplace).toBe(true);
  });

  it("replaceActive ends up revealing the next match", async () => {
    vi.useFakeTimers();
    const stop = startFindWatcher();
    try {
      updateContent("alpha beta alpha");
      openFind({ seed: "alpha", replace: true });
      findState.replaceQuery = "x";
      await searchNow();
      harness.reveals.length = 0;

      await replaceActive();
      expect(harness.edits).toHaveLength(1);
      // The page applies the edit to the document; the watcher then
      // re-runs the search and reveals the next match.
      updateContent("x beta alpha");
      await vi.advanceTimersByTimeAsync(250);

      expect(findState.matches).toHaveLength(1);
      expect(findState.activeIndex).toBe(0);
      expect(harness.reveals.at(-1)?.from).toBe(7);
    } finally {
      stop();
      vi.useRealTimers();
    }
  });

  it("the watcher searches as the query changes", async () => {
    vi.useFakeTimers();
    try {
      const stop = startFindWatcher();
      updateContent("alpha beta");
      openFind();
      findState.query = "alpha";
      await vi.advanceTimersByTimeAsync(250);
      expect(findState.matches).toHaveLength(1);
      expect(harness.reveals).toHaveLength(1);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
