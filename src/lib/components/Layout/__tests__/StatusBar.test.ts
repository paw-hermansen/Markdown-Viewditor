// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import StatusBar from "../StatusBar.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";

const { mockEditorState, mockSettingsState, mockLevelState, mockTabs } =
  vi.hoisted(() => ({
    mockTabs: { viewMode: "split" as string },
    mockEditorState: {
      content: "test content",
      cursorLine: 5,
      cursorCol: 12,
      wordCount: 42,
    },
    mockSettingsState: {
      markdownLevel: "advanced" as const,
      enabledFeatures: [
        "tables",
        "strikethrough",
        "task-lists",
        "autolinks",
        "footnotes",
        "raw-html",
        "frontmatter",
      ],
    },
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
}));

vi.mock("$lib/stores/tabs.svelte", () => ({
  activeViewMode: () => mockTabs.viewMode,
}));

vi.mock("$lib/stores/settings.svelte", () => ({
  settingsState: mockSettingsState,
  updateSetting: vi.fn((key: string, value: unknown) => {
    (mockSettingsState as Record<string, unknown>)[key] = value;
  }),
}));

vi.mock("$lib/stores/markdown-levels.svelte", () => ({
  levelState: mockLevelState,
}));

vi.mock("$lib/utils/markdown-levels", () => ({
  MAX_DISPLAY_LINES: 5,
  listFeatureToggles: () => [
    {
      id: "tables",
      label: "Tables",
      presets: { github: true, advanced: true },
    },
    {
      id: "strikethrough",
      label: "Strikethrough `~~x~~`",
      presets: { github: true, advanced: true },
    },
    {
      id: "task-lists",
      label: "Task lists `- [ ]`",
      presets: { github: true, advanced: true },
    },
    {
      id: "autolinks",
      label: "Bare-URL autolinks",
      presets: { github: true, advanced: true },
    },
    {
      id: "footnotes",
      label: "Footnotes `[^x]`",
      presets: { github: true, advanced: true },
    },
    {
      id: "raw-html",
      label: "Raw HTML",
      presets: { github: true, advanced: true },
    },
    {
      id: "frontmatter",
      label: "YAML frontmatter",
      presets: { advanced: true },
    },
  ],
  presetFor: (level: "basic" | "github" | "advanced") =>
    level === "basic"
      ? []
      : level === "github"
        ? [
            "tables",
            "strikethrough",
            "task-lists",
            "autolinks",
            "footnotes",
            "raw-html",
          ]
        : [
            "tables",
            "strikethrough",
            "task-lists",
            "autolinks",
            "footnotes",
            "raw-html",
            "frontmatter",
          ],
  presetForEnabled: (enabledIds: string[]) => {
    const set = new Set(enabledIds);
    for (const level of ["advanced", "github", "basic"] as const) {
      const preset =
        level === "basic"
          ? []
          : level === "github"
            ? [
                "tables",
                "strikethrough",
                "task-lists",
                "autolinks",
                "footnotes",
                "raw-html",
              ]
            : [
                "tables",
                "strikethrough",
                "task-lists",
                "autolinks",
                "footnotes",
                "raw-html",
                "frontmatter",
              ];
      if (preset.length !== set.size) continue;
      if (preset.every((id) => set.has(id))) return level;
    }
    return "custom";
  },
  violationMessage: (v: { label: string }) => `${v.label} (warning)`,
  // Mirrors the real comparator (required-preset group, then label).
  compareFeatureToggles: (
    a: { label: string; presets: { github?: boolean; advanced: boolean } },
    b: { label: string; presets: { github?: boolean; advanced: boolean } },
  ) => {
    const rank = (t: { presets: { github?: boolean; advanced: boolean } }) =>
      t.presets.github ? 0 : t.presets.advanced ? 1 : 2;
    const group = rank(a) - rank(b);
    return group !== 0
      ? group
      : a.label.localeCompare(b.label, undefined, {
          sensitivity: "base",
          numeric: true,
        });
  },
}));

describe("StatusBar", () => {
  beforeEach(() => {
    mockSettingsState.markdownLevel = "advanced";
    mockSettingsState.enabledFeatures = [
      "tables",
      "strikethrough",
      "task-lists",
      "autolinks",
      "footnotes",
      "raw-html",
      "frontmatter",
    ];
    mockLevelState.violations = [];
  });

  it("displays cursor position", () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    expect(screen.getByText("Line 5, Col 12")).toBeInTheDocument();
  });

  it("displays word count", () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    expect(screen.getByText("42 words")).toBeInTheDocument();
  });

  it("shows cursor position in editor mode", () => {
    mockTabs.viewMode = "editor";
    render(StatusBar);
    expect(screen.getByText("Line 5, Col 12")).toBeInTheDocument();
  });

  // Regression: the gate follows the `viewMode` prop (the active tab's mode),
  // not `settingsState.viewMode`, which drifts from the real mode on tab
  // switches and used to hide the cursor readout while the editor was visible.
  it("hides cursor position but keeps word count in viewer mode", () => {
    mockTabs.viewMode = "viewer";
    render(StatusBar);
    expect(screen.queryByText("Line 5, Col 12")).not.toBeInTheDocument();
    expect(screen.getByText("42 words")).toBeInTheDocument();
  });

  it("displays Markdown and UTF-8 indicators", () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    expect(screen.getByText("Markdown")).toBeInTheDocument();
    expect(screen.getByText("UTF-8")).toBeInTheDocument();
  });

  it("renders a level dropdown button showing the current level label", () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    const btn = screen.getByLabelText(
      "Markdown compatibility level",
    ) as HTMLButtonElement;
    expect(btn).toBeInTheDocument();
    // Default level is 'advanced' -> label shows "Advanced".
    expect(btn.textContent).toContain("Advanced");
  });

  it("opens the level popover and selecting a preset calls updateSetting", async () => {
    const { updateSetting } = await import("$lib/stores/settings.svelte");
    mockTabs.viewMode = "split";
    render(StatusBar);
    const levelBtn = screen.getByLabelText("Markdown compatibility level");
    await fireEvent.click(levelBtn);
    const basicBtn = screen.getByRole("button", { name: "Basic" });
    await fireEvent.click(basicBtn);
    expect(updateSetting).toHaveBeenCalledWith("enabledFeatures", []);
    expect(updateSetting).toHaveBeenCalledWith("markdownLevel", "basic");
  });

  it("shows the feature checklist in the popover and toggling flips to custom", async () => {
    const { updateSetting } = await import("$lib/stores/settings.svelte");
    mockTabs.viewMode = "split";
    render(StatusBar);
    const levelBtn = screen.getByLabelText("Markdown compatibility level");
    await fireEvent.click(levelBtn);
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBe(7);
    // Uncheck the "Tables" toggle; the enabledFeatures array should drop
    // "tables" (kept in registry order) and the level should flip to "custom".
    await fireEvent.click(screen.getByRole("checkbox", { name: "Tables" }));
    expect(updateSetting).toHaveBeenCalledWith("enabledFeatures", [
      "strikethrough",
      "task-lists",
      "autolinks",
      "footnotes",
      "raw-html",
      "frontmatter",
    ]);
    expect(updateSetting).toHaveBeenCalledWith("markdownLevel", "custom");
  });

  it("sorts the checklist by required preset group, then label", async () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    await fireEvent.click(
      screen.getByLabelText("Markdown compatibility level"),
    );
    const labels = screen
      .getAllByRole("checkbox")
      .map((cb) => (cb.closest("label") as HTMLElement).title);
    expect(labels).toEqual([
      // github preset group, alphabetical
      "Bare-URL autolinks",
      "Footnotes `[^x]`",
      "Raw HTML",
      "Strikethrough `~~x~~`",
      "Tables",
      "Task lists `- [ ]`",
      // advanced-only group, alphabetical
      "YAML frontmatter",
    ]);
  });

  it("marks the level popover scrollable and fades while more list lies below", async () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    await fireEvent.click(
      screen.getByLabelText("Markdown compatibility level"),
    );
    const pop = document.querySelector(".popover") as HTMLElement;
    // jsdom has no layout: fake the scroll metrics.
    Object.defineProperty(pop, "scrollHeight", {
      value: 300,
      configurable: true,
    });
    Object.defineProperty(pop, "clientHeight", {
      value: 100,
      configurable: true,
    });
    Object.defineProperty(pop, "scrollTop", {
      value: 0,
      configurable: true,
    });

    await fireEvent.scroll(pop);
    expect(pop.classList.contains("scrollable")).toBe(true);
    expect(pop.classList.contains("can-scroll-down")).toBe(true);

    // Scrolled to the bottom: still scrollable, but the fade is dropped.
    Object.defineProperty(pop, "scrollTop", {
      value: 200,
      configurable: true,
    });
    await fireEvent.scroll(pop);
    expect(pop.classList.contains("scrollable")).toBe(true);
    expect(pop.classList.contains("can-scroll-down")).toBe(false);
  });

  it("adds no scroll cue when the list fits", async () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    await fireEvent.click(
      screen.getByLabelText("Markdown compatibility level"),
    );
    const pop = document.querySelector(".popover") as HTMLElement;
    // jsdom's zero metrics mean the content fits.
    await fireEvent.scroll(pop);
    expect(pop.classList.contains("scrollable")).toBe(false);
    expect(pop.classList.contains("can-scroll-down")).toBe(false);
  });

  it("hides the violation badge when there are no violations", () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    const badge = screen.queryByLabelText(/markdown feature violations/);
    expect(badge).not.toBeNull();
    expect(badge!.className).toContain("hidden");
  });

  it("shows the violation badge when violations exist and lists them", async () => {
    mockLevelState.violations = [
      {
        id: "raw-html",
        label: "Raw HTML",
        presets: { github: true, advanced: true },
        lines: [3],
      },
    ];
    mockTabs.viewMode = "split";
    render(StatusBar);
    const badge = screen.getByLabelText(
      "1 markdown feature violations",
    ) as HTMLButtonElement;
    expect(badge).toBeInTheDocument();
    await fireEvent.click(badge);
    expect(screen.getByText("Raw HTML (warning)")).toBeInTheDocument();
    expect(screen.getByText(/line: 3/)).toBeInTheDocument();
  });

  it("sorts violation rows by required preset group, then label", async () => {
    mockLevelState.violations = [
      {
        id: "frontmatter",
        label: "YAML frontmatter",
        presets: { advanced: true },
        lines: [1],
      },
      {
        id: "tables",
        label: "Tables",
        presets: { github: true, advanced: true },
        lines: [4],
      },
      {
        id: "highlight",
        label: "Highlight ==x==",
        presets: { advanced: true },
        lines: [9],
      },
      {
        id: "raw-html",
        label: "Raw HTML",
        presets: { github: true, advanced: true },
        lines: [2],
      },
    ];
    mockTabs.viewMode = "split";
    const { container } = render(StatusBar);
    await fireEvent.click(
      screen.getByLabelText("4 markdown feature violations"),
    );
    const msgs = Array.from(container.querySelectorAll(".violation-msg")).map(
      (el) => el.textContent,
    );
    expect(msgs).toEqual([
      // github preset group, alphabetical
      "Raw HTML (warning)",
      "Tables (warning)",
      // advanced-only group, alphabetical
      "Highlight ==x== (warning)",
      "YAML frontmatter (warning)",
    ]);
  });

  it("has no accessibility violations", async () => {
    mockTabs.viewMode = "split";
    const { container } = render(StatusBar);
    await checkA11y(container);
  });

  it("closes the level popover on outside click", async () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    const levelBtn = screen.getByLabelText("Markdown compatibility level");
    await fireEvent.click(levelBtn);
    expect(document.querySelector(".level-popover")).toBeInTheDocument();
    await fireEvent.click(document.body);
    expect(document.querySelector(".level-popover")).not.toBeInTheDocument();
  });

  it("closes the level popover on Escape", async () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    const levelBtn = screen.getByLabelText("Markdown compatibility level");
    await fireEvent.click(levelBtn);
    const pop = document.querySelector(".level-popover") as HTMLElement;
    await fireEvent.keyDown(pop, { key: "Escape" });
    expect(document.querySelector(".level-popover")).not.toBeInTheDocument();
  });

  it("opening one popover closes the others (mutual exclusion)", async () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    await fireEvent.click(
      screen.getByLabelText("Markdown compatibility level"),
    );
    expect(document.querySelector(".level-popover")).toBeInTheDocument();
    // Open the zoom popover — the level popover must close.
    await fireEvent.click(screen.getByLabelText("Zoom level"));
    expect(document.querySelector(".level-popover")).not.toBeInTheDocument();
  });

  it("glues the open popover to the trigger's right edge (no slide on relabel)", async () => {
    mockTabs.viewMode = "split";
    render(StatusBar);
    const levelBtn = screen.getByLabelText("Markdown compatibility level");
    // jsdom has no layout: stand in for the right-packed status bar row.
    // The trigger's right edge sits at x=400; the popover is 220 wide.
    const rect = (left: number, right: number) =>
      ({
        left,
        right,
        width: right - left,
        top: 740,
        bottom: 780,
        x: left,
        y: 740,
        height: 40,
        toJSON: () => ({}),
      }) as DOMRect;
    levelBtn.getBoundingClientRect = () => rect(320, 400);
    await fireEvent.click(levelBtn);
    const pop = document.querySelector(".level-popover") as HTMLElement;
    pop.parentElement!.getBoundingClientRect = () => rect(320, 400);
    pop.getBoundingClientRect = () => rect(180, 400);
    // Placement runs on a frame after the popover opens; wait for it.
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    // Right-based anchoring is what keeps the popover glued when the button
    // relabels ("Advanced" -> "Basic") and its width changes — a left offset
    // would carry the old width and slide the popover off the button.
    expect(pop.style.left).toBe("auto");
    expect(pop.style.right).toBe("0px");
  });
});
