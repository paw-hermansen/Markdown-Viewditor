// @vitest-environment jsdom
/**
 * The app-wide find bar: one session UI for every view mode. The bar binds
 * the find store; matches come from find-matches.ts and the panes are
 * painted through the page's FindExecutor (faked here).
 */
import { render, fireEvent, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it } from "vitest";

import FindBar from "../FindBar.svelte";
import {
  closeFind,
  findState,
  openFind,
  registerFindExecutor,
  searchNow,
  toggleReplace,
  type FindExecutor,
} from "$lib/stores/find.svelte";
import { updateContent } from "$lib/stores/editor.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";
import type { FindEdit } from "$lib/utils/editor-find";
import type { FindMatch } from "$lib/utils/find-matches";

function fakeExecutor() {
  const reveals: FindMatch[] = [];
  const edits: FindEdit[][] = [];
  const executor: FindExecutor = {
    highlight: () => {},
    reveal: (match) => reveals.push(match),
    applyEdits: (batch) => edits.push([...batch]),
  };
  return { executor, reveals, edits };
}

function queryField(): HTMLInputElement {
  return screen.getByLabelText("Find in document") as HTMLInputElement;
}

describe("FindBar", () => {
  let harness: ReturnType<typeof fakeExecutor>;

  beforeEach(async () => {
    harness = fakeExecutor();
    registerFindExecutor(harness.executor);
    findState.open = true;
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

  it("shows the match counter", async () => {
    updateContent("alpha beta alpha");
    openFind({ seed: "alpha" });
    await searchNow();
    render(FindBar);

    expect(screen.getByText("1 of 2")).toBeInTheDocument();
  });

  it("typing a query searches and Enter advances to the next match", async () => {
    updateContent("alpha beta alpha");
    openFind({ seed: "alpha" });
    await searchNow();
    render(FindBar);

    await fireEvent.input(queryField(), { target: { value: "alpha" } });
    await searchNow();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();

    await fireEvent.keyDown(queryField(), { key: "Enter" });
    expect(findState.activeIndex).toBe(1);
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    expect(harness.reveals.at(-1)?.from).toBe(11);

    await fireEvent.keyDown(queryField(), { key: "Enter", shiftKey: true });
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
  });

  it("Escape closes the session", async () => {
    render(FindBar);
    await fireEvent.keyDown(queryField(), { key: "Escape" });
    expect(findState.open).toBe(false);
  });

  it("option toggles flip the session options", async () => {
    render(FindBar);

    const caseToggle = screen.getByLabelText("Match case");
    expect(caseToggle).toHaveAttribute("aria-pressed", "false");
    await fireEvent.click(caseToggle);
    expect(findState.caseSensitive).toBe(true);
    expect(caseToggle).toHaveAttribute("aria-pressed", "true");

    await fireEvent.click(screen.getByLabelText("Regular expression"));
    expect(findState.regexp).toBe(true);
  });

  it("the replace row replaces the active match over its expanded span", async () => {
    updateContent("**some** ~~words~~");
    openFind({ seed: "some words", replace: true });
    findState.replaceQuery = "other text";
    await searchNow();
    render(FindBar);

    expect(screen.getByLabelText("Replace with")).toBeInTheDocument();
    await fireEvent.click(screen.getByTitle("Replace (Enter)"));
    // The replace computes against the live document asynchronously.
    await waitFor(() =>
      expect(harness.edits[0][0]).toEqual({
        from: 0,
        to: 18,
        insert: "other text",
      }),
    );
  });

  it("the chip names matches that only exist in the source", async () => {
    updateContent("**bold**");
    openFind({ seed: "**bold**" });
    await searchNow();
    render(FindBar);

    expect(findState.matches[0].kind).toBe("source");
    expect(screen.getByText("matched in source")).toBeInTheDocument();
    expect(screen.getByText("**bold**")).toBeInTheDocument();
  });

  it("the chip names a formatting-spanning match in source terms", async () => {
    updateContent("**some** ~~words~~");
    openFind({ seed: "some words" });
    await searchNow();
    render(FindBar);

    // Searching, not replacing: the chip just shows how the match is
    // written in the source — which is also what a replace would rewrite.
    expect(screen.getByText("matched in source")).toBeInTheDocument();
    expect(screen.getByText("**some** ~~words~~")).toBeInTheDocument();
    expect(screen.queryByText("replaces")).not.toBeInTheDocument();
  });

  it("opening with Ctrl+F hides the replace row again", async () => {
    updateContent("alpha");
    openFind({ seed: "alpha", replace: true });
    await searchNow();
    render(FindBar);
    expect(screen.getByLabelText("Replace with")).toBeInTheDocument();

    closeFind();
    openFind({ seed: "alpha" });
    await searchNow();
    await waitFor(() =>
      expect(screen.queryByLabelText("Replace with")).not.toBeInTheDocument(),
    );
    // the typed replace text is remembered
    expect(findState.replaceQuery).toBe("");
  });

  it("has no accessibility violations", async () => {
    updateContent("alpha");
    openFind({ seed: "alpha", replace: true });
    await searchNow();
    const { container } = render(FindBar);
    await checkA11y(container);
  });

  it("toggleReplace shows the row on the open bar", async () => {
    render(FindBar);
    expect(screen.queryByLabelText("Replace with")).not.toBeInTheDocument();
    toggleReplace();
    expect(await screen.findByLabelText("Replace with")).toBeInTheDocument();
    closeFind();
  });
});
