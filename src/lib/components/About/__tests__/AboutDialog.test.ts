// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi } from "vitest";
import { openUrl } from "@tauri-apps/plugin-opener";
import AboutDialog from "../AboutDialog.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";
import { clearCommands, registerCommands } from "$lib/commands/registry.svelte";
import { buildPageCommands } from "$lib/commands/page-commands";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../../../LICENSE?raw", () => ({
  default: "MIT License\n\nCopyright (c) 2026 Paw Hermansen",
}));

const { mockUpdateStatus, mockCheckForUpdates, mockUpdateUi } = vi.hoisted(
  () => ({
    mockUpdateStatus: {
      available: false,
      version: "",
      pendingUpdate: null as unknown,
    },
    mockCheckForUpdates: vi.fn().mockResolvedValue(false),
    mockUpdateUi: {
      phase: "idle" as string,
      message: "",
      pct: 0,
    },
  }),
);

vi.mock("$lib/stores/update.svelte", () => ({
  updateStatus: mockUpdateStatus,
  checkForUpdates: mockCheckForUpdates,
  updaterState: { enabled: true },
  // The dialog is presentation only — the machine lives in the store.
  updateUi: mockUpdateUi,
  isUpdateBusy: () =>
    mockUpdateUi.phase === "checking" ||
    mockUpdateUi.phase === "downloading" ||
    mockUpdateUi.phase === "installing",
  showAvailableUpdate: vi.fn(),
  runUpdateCheck: vi.fn().mockResolvedValue(false),
  downloadAndInstall: vi.fn(),
}));

const { mockSettingsState, mockUpdateSetting } = vi.hoisted(() => ({
  mockSettingsState: {
    autoCheckUpdates: false,
  },
  mockUpdateSetting: vi.fn((_key: string, value: boolean) => {
    mockSettingsState.autoCheckUpdates = value;
  }),
}));

vi.mock("$lib/stores/settings.svelte", () => ({
  settingsState: mockSettingsState,
  updateSetting: mockUpdateSetting,
}));

describe("AboutDialog", () => {
  it("does not render when open is false", () => {
    render(AboutDialog, { props: { open: false, onClose: vi.fn() } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders dialog when open is true", () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("shows About tab content by default", () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    expect(screen.getByText("Author")).toBeInTheDocument();
    expect(screen.getByText("Paw Hermansen")).toBeInTheDocument();
  });

  it("Ctrl+Tab cycles the dialog's own tabs and wraps", async () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    const tablist = screen.getByRole("tablist");

    await fireEvent.keyDown(tablist, {
      key: "Tab",
      code: "Tab",
      ctrlKey: true,
    });
    expect(
      screen.getByRole("tab", { name: "Keyboard Shortcuts" }),
    ).toHaveAttribute("aria-selected", "true");

    await fireEvent.keyDown(tablist, {
      key: "Tab",
      code: "Tab",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(screen.getByRole("tab", { name: "About" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Wraps backwards from the first tab to the last.
    await fireEvent.keyDown(tablist, {
      key: "Tab",
      code: "Tab",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(screen.getByRole("tab", { name: "License" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("matches the physical key when a webview reports an odd e.key", async () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    const tablist = screen.getByRole("tablist");

    await fireEvent.keyDown(tablist, {
      key: "Tab",
      code: "Tab",
      ctrlKey: true,
    });
    // Some webviews report an unexpected character for the shifted combo —
    // the physical key must still win (the command registry matches code).
    await fireEvent.keyDown(tablist, {
      key: "Unidentified",
      code: "Tab",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(screen.getByRole("tab", { name: "About" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("Ctrl+PageUp/PageDown cycle tabs as the alternate combo", async () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    const tablist = screen.getByRole("tablist");

    await fireEvent.keyDown(tablist, {
      key: "PageDown",
      code: "PageDown",
      ctrlKey: true,
    });
    expect(
      screen.getByRole("tab", { name: "Keyboard Shortcuts" }),
    ).toHaveAttribute("aria-selected", "true");
    await fireEvent.keyDown(tablist, {
      key: "PageUp",
      code: "PageUp",
      ctrlKey: true,
    });
    expect(screen.getByRole("tab", { name: "About" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Plain PageUp/PageDown work from the tab strip too (ARIA alternates) —
    // and must not double-step with the dialog-level handler.
    await fireEvent.keyDown(tablist, { key: "PageDown", code: "PageDown" });
    expect(
      screen.getByRole("tab", { name: "Keyboard Shortcuts" }),
    ).toHaveAttribute("aria-selected", "true");

    // Shifted PageUp/PageDown is Move Tab Left/Right in the app — inert
    // in the dialog, keeping the combos consistent across both levels.
    await fireEvent.keyDown(tablist, {
      key: "PageUp",
      code: "PageUp",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(
      screen.getByRole("tab", { name: "Keyboard Shortcuts" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("arrow keys move between tabs and the roving tabindex follows", async () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    const tablist = screen.getByRole("tablist");

    await fireEvent.keyDown(tablist, {
      key: "ArrowRight",
      code: "ArrowRight",
    });
    const shortcuts = screen.getByRole("tab", { name: "Keyboard Shortcuts" });
    expect(shortcuts).toHaveAttribute("aria-selected", "true");
    expect(shortcuts).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("tab", { name: "About" })).toHaveAttribute(
      "tabindex",
      "-1",
    );

    await fireEvent.keyDown(tablist, { key: "End", code: "End" });
    expect(screen.getByRole("tab", { name: "License" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await fireEvent.keyDown(tablist, { key: "Home", code: "Home" });
    expect(screen.getByRole("tab", { name: "About" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("links Documentation to the rendered docs on GitHub Pages", async () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    // The Documentation section is one link to the rendered docs landing
    // page (which indexes every guide and example); its URL feeds both the
    // tooltip and the click handler.
    const link = screen.getByRole("button", { name: "Docs and Examples" });
    expect(link).toBeInTheDocument();
    await fireEvent.click(link);
    expect(vi.mocked(openUrl)).toHaveBeenCalledWith(
      "https://paw-hermansen.github.io/Markdown-Viewditor/index.html",
    );
  });

  it("shows all four tabs", () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    expect(screen.getByRole("tab", { name: "About" })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "Keyboard Shortcuts" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "Dependencies" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "License" })).toBeInTheDocument();
  });

  it("renders shortcuts from the registry (incl. Format Document)", async () => {
    // The shortcuts table single-sources its key labels from the command
    // registry — this pins that the once-missing Shift+Alt+F row is present
    // and derives from metadata rather than a hand-copied string.
    clearCommands();
    registerCommands(
      buildPageCommands({
        handleNew: vi.fn(),
        handleOpen: vi.fn(),
        handleSave: vi.fn(),
        handleSaveAs: vi.fn(),
        handleReload: vi.fn(),
        handleCloseWindow: vi.fn(),
        handleQuitAll: vi.fn(),
        handlePrint: vi.fn(),
        togglePalette: vi.fn(),
        cycleViewMode: vi.fn(),
        nextTab: vi.fn(),
        prevTab: vi.fn(),
        moveTabLeft: vi.fn(),
        moveTabRight: vi.fn(),
        closeTab: vi.fn(),
        zoomIn: vi.fn(),
        zoomOut: vi.fn(),
        resetZoom: vi.fn(),
        handleFormatDocument: vi.fn(),
        handleFormatParagraph: vi.fn(),
        handleToggleWordWrap: vi.fn(),
        handleToggleLineNumbers: vi.fn(),
        handleAbout: vi.fn(),
        handleSettings: vi.fn(),
        handleFind: vi.fn(),
        handleReplace: vi.fn(),
        handleFindNext: vi.fn(),
        handleFindPrev: vi.fn(),
        handleFindClose: vi.fn(),
        isFindOpen: vi.fn(() => true),
        handleUndo: vi.fn(),
        handleRedo: vi.fn(),
        handleFormat: vi.fn(),
        handleShowWarnings: vi.fn(),
      }),
    );
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    await fireEvent.click(
      screen.getByRole("tab", { name: "Keyboard Shortcuts" }),
    );
    // Format Document = Shift + Alt + F (rendered as one <kbd> per key).
    const formatDoc = screen.getByText("Format Document").closest("tr")!;
    expect(formatDoc.textContent).toContain("Shift");
    expect(formatDoc.textContent).toContain("Alt");
    expect(formatDoc.textContent).toContain("F");
    // Format Current Paragraph = Shift + Alt + P.
    const formatPara = screen
      .getByText("Format Current Paragraph")
      .closest("tr")!;
    expect(
      Array.from(formatPara.querySelectorAll("kbd")).map((k) => k.textContent),
    ).toEqual(["Alt", "Shift", "P"]);
    // Both format commands live under the "Format" section, not "View".
    const sectionOf = (row: HTMLElement) =>
      row.closest("section")!.querySelector("h2")!.textContent;
    expect(sectionOf(formatDoc)).toBe("Format");
    expect(sectionOf(formatPara)).toBe("Format");
    // Settings row derives from the registry and shows the punctuation
    // character, not the raw `Comma` code, under the command's category.
    const settingsRow = screen.getByText("Settings").closest("tr")!;
    expect(
      Array.from(settingsRow.querySelectorAll("kbd")).map((k) => k.textContent),
    ).toEqual(["Ctrl", ","]);
    expect(sectionOf(settingsRow)).toBe("File");
    // View section keeps cycle/zoom commands only.
    const viewSection = screen.getByRole("heading", { name: "View" });
    expect(viewSection.closest("section")!.textContent).toContain(
      "Cycle View Mode",
    );
    expect(viewSection.closest("section")!.textContent).toContain("Zoom In");
    expect(viewSection.closest("section")!.textContent).not.toContain(
      "Format Document",
    );
    expect(viewSection.closest("section")!.textContent).not.toContain(
      "Format Current Paragraph",
    );
    // Toggle Word Wrap lives under View and shows Alt + Z.
    const wrapRow = screen.getByText("Toggle Word Wrap").closest("tr")!;
    expect(
      Array.from(wrapRow.querySelectorAll("kbd")).map((k) => k.textContent),
    ).toEqual(["Alt", "Z"]);
    expect(sectionOf(wrapRow)).toBe("View");
  });

  it("switches to Dependencies tab on click", async () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    await fireEvent.click(screen.getByRole("tab", { name: "Dependencies" }));
    expect(screen.getByText("Tauri v2")).toBeInTheDocument();
    expect(screen.getByText("Svelte")).toBeInTheDocument();
  });

  it("switches to License tab on click", async () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    await fireEvent.click(screen.getByRole("tab", { name: "License" }));
    expect(
      screen.getByRole("heading", { name: "MIT License" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Copyright \(c\) 2026 Paw Hermansen/),
    ).toBeInTheDocument();
  });

  it("calls onClose on Escape key", async () => {
    const onClose = vi.fn();
    render(AboutDialog, { props: { open: true, onClose } });
    const dialog = screen.getByRole("dialog");
    await fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("calls onClose on Escape key even when focus is outside the dialog", async () => {
    // Regression: with focus on body (e.g. an async opener left focus
    // outside the dialog), the document-level Escape listener must still
    // dismiss the dialog.
    const onClose = vi.fn();
    render(AboutDialog, { props: { open: true, onClose } });
    document.body.focus();
    await fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("calls onClose on close button click", async () => {
    const onClose = vi.fn();
    render(AboutDialog, { props: { open: true, onClose } });
    await fireEvent.click(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalled();
  });

  it("calls onClose on backdrop click", async () => {
    const onClose = vi.fn();
    render(AboutDialog, { props: { open: true, onClose } });
    const backdrop = screen.getByRole("presentation");
    await fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalled();
  });

  it("does not call onClose on dialog content click", async () => {
    const onClose = vi.fn();
    render(AboutDialog, { props: { open: true, onClose } });
    const dialog = screen.getByRole("dialog");
    await fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows auto-check for updates toggle", () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    expect(
      screen.getByText("Auto-check for updates on startup"),
    ).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
  });

  it("shows Check for Updates button", () => {
    render(AboutDialog, { props: { open: true, onClose: vi.fn() } });
    expect(screen.getByText("Check for Updates")).toBeInTheDocument();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(AboutDialog, {
      props: { open: true, onClose: vi.fn() },
    });
    await checkA11y(container);
  });
});
