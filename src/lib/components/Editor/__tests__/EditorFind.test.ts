// @vitest-environment jsdom
/**
 * The editor's side of app-wide find: it paints the shared match list as
 * decorations and applies replace edits. The search UI itself is app-wide
 * (window command registry), so Ctrl+F must NOT open CodeMirror's panel —
 * that regression is pinned here alongside the marks.
 */
import { render } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { undo } from "@codemirror/commands";
import type { EditorView } from "codemirror";
import Editor from "../Editor.svelte";
import type { FindMatch } from "$lib/utils/find-matches";

const {
  mockEditorState,
  mockSettingsState,
  mockViewerState,
  mockGetThemeType,
  mockLevelState,
} = vi.hoisted(() => ({
  mockEditorState: {
    content: "",
    cursorLine: 1,
    cursorCol: 1,
    wordCount: 0,
  },
  mockSettingsState: {
    editorLineNumbers: true,
    editorWordWrap: false,
    markdownLevel: "advanced",
    enabledFeatures: [] as string[],
  },
  mockViewerState: { theme: "github-dark" },
  mockGetThemeType: vi.fn().mockReturnValue("dark"),
  mockLevelState: {
    violations: [] as Array<{
      id: string;
      label: string;
      presets: { github?: boolean; advanced: boolean };
      lines: number[];
    }>,
  },
}));

vi.mock("$lib/stores/editor.svelte", () => ({
  editorState: mockEditorState,
  updateContent: vi.fn(),
  updateCursorPosition: vi.fn(),
}));

vi.mock("$lib/stores/settings.svelte", () => ({
  settingsState: mockSettingsState,
}));

vi.mock("$lib/stores/viewer.svelte", () => ({
  viewerState: mockViewerState,
  getThemeType: mockGetThemeType,
}));

vi.mock("$lib/stores/markdown-levels.svelte", () => ({
  levelState: mockLevelState,
}));

vi.mock("$lib/utils/markdown-levels", () => ({
  violationMessage: (v: { label: string }) => `${v.label} (warning)`,
}));

vi.mock("$lib/utils/theme-css", () => ({
  setTheme: vi.fn(),
}));

function mountWith(content: string) {
  const { component } = render(Editor, { props: { content } });
  return {
    component,
    view: component.getEditorView()! as EditorView,
  };
}

function match(from: number, to: number): FindMatch {
  return {
    from,
    to,
    expandFrom: from,
    expandTo: to,
    kind: "text",
    line: 1,
    pFrom: 0,
    pTo: to - from,
  };
}

describe("Editor find marks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSettingsState.editorLineNumbers = true;
    mockSettingsState.editorWordWrap = false;
    mockSettingsState.markdownLevel = "advanced";
    mockSettingsState.enabledFeatures = [];
    mockLevelState.violations = [];
    mockViewerState.theme = "github-dark";
  });

  it("Ctrl+F no longer opens a CodeMirror search panel", () => {
    const { view } = mountWith("alpha beta");
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "f",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(
      document.querySelector(".cm-panel.cm-search"),
    ).not.toBeInTheDocument();
  });

  it("paints the shared match list and marks the active match", () => {
    const { component } = mountWith("alpha beta alpha gamma alpha");
    const matches = [match(0, 5), match(11, 16), match(23, 28)];

    component.setFindHighlight(matches, 1);

    expect(document.querySelectorAll(".cm-find-hit")).toHaveLength(3);
    const active = document.querySelector(".cm-find-hit-active");
    expect(active).toBeInTheDocument();
    expect(active?.textContent).toBe("alpha"); // the second occurrence
  });

  it("clears the marks when the match list empties", () => {
    const { component } = mountWith("alpha beta alpha");
    component.setFindHighlight([match(0, 5), match(11, 16)], -1);
    expect(document.querySelectorAll(".cm-find-hit")).toHaveLength(2);

    component.setFindHighlight([], -1);
    expect(document.querySelectorAll(".cm-find-hit")).toHaveLength(0);
    expect(
      document.querySelector(".cm-find-hit-active"),
    ).not.toBeInTheDocument();
  });

  it("revealMatch selects and centers the match", () => {
    const { component, view } = mountWith("alpha beta alpha");
    component.revealMatch(match(11, 16));
    const sel = view.state.selection.main;
    expect([sel.from, sel.to]).toEqual([11, 16]);
  });

  it("applyFindEdits applies all replacements as one undo step", () => {
    const { component, view } = mountWith("alpha beta alpha");
    component.applyFindEdits([
      { from: 0, to: 5, insert: "omega" },
      { from: 11, to: 16, insert: "omega" },
    ]);
    expect(view.state.doc.toString()).toBe("omega beta omega");

    undo(view);
    expect(view.state.doc.toString()).toBe("alpha beta alpha");
  });

  it("applyFindEdits is a no-op for an empty edit list", () => {
    const { component, view } = mountWith("alpha beta");
    component.applyFindEdits([]);
    expect(view.state.doc.toString()).toBe("alpha beta");
  });

  it("hides the line-number gutter when the setting is off", () => {
    mockSettingsState.editorLineNumbers = false;
    mountWith("one\ntwo");
    expect(document.querySelector(".cm-lineNumbers")).not.toBeInTheDocument();
  });

  it("marks and selects the replace span, not just the matched text", () => {
    const { component } = mountWith("**some** ~~words~~");
    const cut: FindMatch = {
      from: 2,
      to: 16,
      expandFrom: 0,
      expandTo: 18,
      kind: "text",
      line: 1,
    };
    component.setFindHighlight([cut], 0);
    // The mark covers the replace span — what Replace overwrites.
    expect(document.querySelector(".cm-find-hit-active")?.textContent).toBe(
      "**some** ~~words~~",
    );

    component.revealMatch(cut);
    const sel = (component.getEditorView() as EditorView).state.selection.main;
    expect([sel.from, sel.to]).toEqual([0, 18]);
  });

  it("drops selection-match highlighting while find marks are up", () => {
    const { component, view } = mountWith("alpha beta alpha");
    // The editor's own feature: other occurrences of the selection are
    // tinted with .cm-selectionMatch — green, over the find colors.
    view.dispatch({ selection: { anchor: 0, head: 5 } });
    expect(
      document.querySelectorAll(".cm-selectionMatch").length,
    ).toBeGreaterThan(0);

    // While find paints every occurrence itself, that layer must go.
    component.setFindHighlight([match(0, 5), match(11, 16)], 0);
    expect(document.querySelectorAll(".cm-selectionMatch")).toHaveLength(0);
    expect(document.querySelectorAll(".cm-find-hit")).toHaveLength(2);

    // Cleared: the selection-match feature comes back.
    component.setFindHighlight([], -1);
    expect(
      document.querySelectorAll(".cm-selectionMatch").length,
    ).toBeGreaterThan(0);
  });
});
