// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  closeFind,
  findNext,
  findPrev,
  findState,
  openFind,
  registerFindExecutor,
  replaceActive,
  replaceAll,
  searchNow,
  setOption,
  startFindWatcher,
  toggleReplace,
  type FindExecutor,
} from "$lib/stores/find.svelte";
import { updateContent } from "$lib/stores/editor.svelte";
import type { FindEdit } from "$lib/utils/editor-find";
import type { FindMatch } from "$lib/utils/find-matches";

function fakeExecutor() {
  const highlights: Array<{ matches: FindMatch[]; activeIndex: number }> = [];
  const reveals: FindMatch[] = [];
  const edits: FindEdit[][] = [];
  const executor: FindExecutor = {
    highlight: (matches, activeIndex) =>
      highlights.push({ matches, activeIndex }),
    reveal: (match) => reveals.push(match),
    applyEdits: (batch) => edits.push([...batch]),
  };
  return { executor, highlights, reveals, edits };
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

  it("replaceActive writes over the expanded span and moves on", async () => {
    updateContent("alpha alpha alpha");
    openFind({ seed: "alpha", replace: true });
    findState.replaceQuery = "x";
    await searchNow();
    replaceActive();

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
    replaceActive();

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
    replaceAll();

    expect(harness.edits).toHaveLength(1);
    expect(harness.edits[0]).toEqual([
      { from: 0, to: 5, insert: "omega" },
      { from: 11, to: 16, insert: "omega" },
    ]);
  });

  it("replaceAll leaves colliding replace spans to the user", () => {
    updateContent("**x** y **x** y");
    // Two matches whose expanded spans overlap (a replace that consumes
    // formatting): only the earlier one is replaced.
    findState.matches = [
      injectedMatch(2, 7, [0, 7]),
      injectedMatch(6, 9, [6, 9]),
    ];
    findState.activeIndex = 0;
    findState.replaceQuery = "X";
    replaceAll();

    expect(harness.edits).toHaveLength(1);
    expect(harness.edits[0]).toEqual([{ from: 0, to: 7, insert: "X" }]);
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

  it("toggleReplace opens with the row and toggles it afterwards", () => {
    toggleReplace();
    expect(findState.open).toBe(true);
    expect(findState.showReplace).toBe(true);

    toggleReplace();
    expect(findState.showReplace).toBe(false);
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

      replaceActive();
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
