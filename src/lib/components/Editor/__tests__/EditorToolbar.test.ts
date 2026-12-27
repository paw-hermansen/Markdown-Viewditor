// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import EditorToolbar from "../EditorToolbar.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";
import { clearCommands, registerCommands } from "$lib/commands/registry.svelte";
import { buildPageCommands } from "$lib/commands/page-commands";

describe("EditorToolbar", () => {
  beforeEach(() => {
    // Titles are single-sourced from the command registry; register the real
    // table so `commandTitle('edit.…')` resolves to the pinned tooltips.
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
  });

  it("renders all 13 format buttons", () => {
    render(EditorToolbar, { props: { onFormat: vi.fn() } });
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(13);
  });

  it("calls onFormat with correct format id on click", async () => {
    const onFormat = vi.fn();
    render(EditorToolbar, { props: { onFormat } });

    const boldButton = screen.getByTitle("Bold (Ctrl+B)");
    await fireEvent.click(boldButton);
    expect(onFormat).toHaveBeenCalledWith("bold");

    const italicButton = screen.getByTitle("Italic (Ctrl+I)");
    await fireEvent.click(italicButton);
    expect(onFormat).toHaveBeenCalledWith("italic");

    const linkButton = screen.getByTitle("Link (Ctrl+K)");
    await fireEvent.click(linkButton);
    expect(onFormat).toHaveBeenCalledWith("link");
  });

  it("calls onFormat for all format types", async () => {
    const onFormat = vi.fn();
    render(EditorToolbar, { props: { onFormat } });

    const expectedFormats = [
      { title: "Bold (Ctrl+B)", id: "bold" },
      { title: "Italic (Ctrl+I)", id: "italic" },
      { title: "Strikethrough (Ctrl+Shift+X)", id: "strikethrough" },
      { title: "Highlight (Ctrl+Shift+M)", id: "highlight" },
      { title: "Heading (Ctrl+Shift+H)", id: "heading" },
      { title: "Link (Ctrl+K)", id: "link" },
      { title: "Image (Ctrl+Shift+I)", id: "image" },
      { title: "Code (Ctrl+E, toggles)", id: "code" },
      { title: "Bullet List (Ctrl+Shift+8)", id: "bullet" },
      { title: "Numbered List (Ctrl+Shift+7)", id: "numbered" },
      { title: "Task List", id: "task" },
      { title: "Blockquote", id: "quote" },
      { title: "Horizontal Rule", id: "hr" },
    ];

    for (const { title, id } of expectedFormats) {
      onFormat.mockClear();
      const button = screen.getByTitle(title);
      await fireEvent.click(button);
      expect(onFormat).toHaveBeenCalledWith(id);
    }
  });

  it("prevents default on mousedown", async () => {
    const onFormat = vi.fn();
    render(EditorToolbar, { props: { onFormat } });

    const boldButton = screen.getByTitle("Bold (Ctrl+B)");
    const event = new MouseEvent("mousedown", { bubbles: true });
    const spy = vi.spyOn(event, "preventDefault");
    await fireEvent(boldButton, event);
    expect(spy).toHaveBeenCalled();
  });

  it("renders buttons with correct title attributes", () => {
    render(EditorToolbar, { props: { onFormat: vi.fn() } });

    expect(screen.getByTitle("Bold (Ctrl+B)")).toBeInTheDocument();
    expect(screen.getByTitle("Italic (Ctrl+I)")).toBeInTheDocument();
    expect(
      screen.getByTitle("Strikethrough (Ctrl+Shift+X)"),
    ).toBeInTheDocument();
    expect(screen.getByTitle("Highlight (Ctrl+Shift+M)")).toBeInTheDocument();
    expect(screen.getByTitle("Heading (Ctrl+Shift+H)")).toBeInTheDocument();
    expect(screen.getByTitle("Link (Ctrl+K)")).toBeInTheDocument();
    expect(screen.getByTitle("Image (Ctrl+Shift+I)")).toBeInTheDocument();
    expect(screen.getByTitle("Code (Ctrl+E, toggles)")).toBeInTheDocument();
    expect(screen.getByTitle("Bullet List (Ctrl+Shift+8)")).toBeInTheDocument();
    expect(
      screen.getByTitle("Numbered List (Ctrl+Shift+7)"),
    ).toBeInTheDocument();
    expect(screen.getByTitle("Task List")).toBeInTheDocument();
    expect(screen.getByTitle("Blockquote")).toBeInTheDocument();
    expect(screen.getByTitle("Horizontal Rule")).toBeInTheDocument();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(EditorToolbar, {
      props: { onFormat: vi.fn() },
    });
    await checkA11y(container);
  });
});
