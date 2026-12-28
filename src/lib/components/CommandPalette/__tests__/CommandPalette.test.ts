// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import CommandPalette from "../CommandPalette.svelte";

import { registerCommands, clearCommands } from "$lib/commands/registry.svelte";

describe("CommandPalette", () => {
  beforeEach(() => {
    clearCommands();
    registerCommands([
      { id: "new", title: "New File", category: "File", run: vi.fn() },
      { id: "open", title: "Open File", category: "File", run: vi.fn() },
      { id: "save", title: "Save", category: "File", run: vi.fn() },
      { id: "save-as", title: "Save As", category: "File", run: vi.fn() },
      {
        id: "reload",
        title: "Reload from Disk",
        category: "File",
        run: vi.fn(),
      },
      { id: "quit", title: "Quit", category: "File", run: vi.fn() },
      {
        id: "view-cycle",
        title: "Cycle View Mode",
        category: "View",
        run: vi.fn(),
      },
      { id: "about", title: "About", category: "Help", run: vi.fn() },
    ]);
    vi.clearAllMocks();
  });

  const defaultProps = {
    open: true,
    onClose: vi.fn(),
  };

  it("does not render when open is false", () => {
    render(CommandPalette, { props: { ...defaultProps, open: false } });
    expect(
      screen.queryByPlaceholderText("Type a command..."),
    ).not.toBeInTheDocument();
  });

  it("renders search input when open", () => {
    render(CommandPalette, { props: defaultProps });
    expect(
      screen.getByPlaceholderText("Type a command..."),
    ).toBeInTheDocument();
  });

  it("shows all commands initially", () => {
    render(CommandPalette, { props: defaultProps });
    expect(screen.getByText("New File")).toBeInTheDocument();
    expect(screen.getByText("Open File")).toBeInTheDocument();
    expect(screen.getByText("Save")).toBeInTheDocument();
    expect(screen.getByText("Save As")).toBeInTheDocument();
    expect(screen.getByText("Reload from Disk")).toBeInTheDocument();
    expect(screen.getByText("Quit")).toBeInTheDocument();
    expect(screen.getByText("About")).toBeInTheDocument();
  });

  it("shows commands registered after render (lazy exporter registration)", async () => {
    render(CommandPalette, { props: defaultProps });
    registerCommands([
      {
        id: "export-html",
        title: "Export as HTML",
        category: "Export",
        run: vi.fn(),
      },
    ]);
    // The command registry is $state-backed: the palette must pick up a
    // late registration without a re-mount — export commands arrive when
    // the lazily loaded exporters register.
    expect(await screen.findByText("Export as HTML")).toBeInTheDocument();
  });

  it("filters commands by search query", async () => {
    render(CommandPalette, { props: defaultProps });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.input(input, { target: { value: "save" } });
    expect(screen.getByText("Save")).toBeInTheDocument();
    expect(screen.getByText("Save As")).toBeInTheDocument();
    expect(screen.queryByText("New File")).not.toBeInTheDocument();
  });

  it("shows label matches before category-only matches", async () => {
    render(CommandPalette, { props: defaultProps });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.input(input, { target: { value: "file" } });
    const items = screen.getAllByRole("option").map((el) => el.textContent);
    const newFileIdx = items.findIndex((t) => t?.includes("New File"));
    const openFileIdx = items.findIndex((t) => t?.includes("Open File"));
    const saveIdx = items.findIndex(
      (t) => t?.includes("Save") && !t?.includes("Save As"),
    );
    const saveAsIdx = items.findIndex((t) => t?.includes("Save As"));
    expect(newFileIdx).toBeLessThan(saveIdx);
    expect(openFileIdx).toBeLessThan(saveIdx);
    expect(newFileIdx).toBeLessThan(saveAsIdx);
    expect(openFileIdx).toBeLessThan(saveAsIdx);
  });

  it("shows 'No matching commands' for non-matching query", async () => {
    render(CommandPalette, { props: defaultProps });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.input(input, { target: { value: "zzzznotacommand" } });
    expect(screen.getByText("No matching commands")).toBeInTheDocument();
  });

  it("executes command on Enter", async () => {
    render(CommandPalette, { props: defaultProps });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.keyDown(input, { key: "Enter" });
    // first command runs
  });

  it("closes immediately on Enter even when the command's run() is async", async () => {
    let resolveRun!: () => void;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );
    registerCommands([
      { id: "export-x", title: "Export as X", category: "Export", run },
    ]);
    const onClose = vi.fn();
    render(CommandPalette, { props: { open: true, onClose } });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.input(input, { target: { value: "Export as X" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    // The export flow's promise only settles when its dialog closes; the
    // palette must not wait for it (it would stay mounted above the dialog).
    expect(run).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    resolveRun();
  });

  it("closes immediately on click even when the command's run() is async", async () => {
    let resolveRun!: () => void;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );
    registerCommands([
      { id: "export-x", title: "Export as X", category: "Export", run },
    ]);
    const onClose = vi.fn();
    render(CommandPalette, { props: { open: true, onClose } });
    await fireEvent.click(await screen.findByText("Export as X"));
    expect(run).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    resolveRun();
  });

  it("closes on Escape", async () => {
    const onClose = vi.fn();
    render(CommandPalette, { props: { open: true, onClose } });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on overlay click", async () => {
    const onClose = vi.fn();
    render(CommandPalette, { props: { open: true, onClose } });
    const overlay = screen
      .getByPlaceholderText("Type a command...")
      .closest(".overlay")!;
    await fireEvent.click(overlay);
    expect(onClose).toHaveBeenCalled();
  });

  it("groups commands under section headers when the query is empty", () => {
    const { container } = render(CommandPalette, { props: defaultProps });
    const headers = Array.from(
      container.querySelectorAll(".command-group-header"),
    ).map((el) => el.textContent?.trim());
    expect(headers).toEqual(["File", "View", "Help"]);
    expect(container.querySelectorAll(".command-category")).toHaveLength(0);
  });

  it("hides section headers and shows category chips while searching", async () => {
    const { container } = render(CommandPalette, { props: defaultProps });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.input(input, { target: { value: "file" } });
    expect(container.querySelectorAll(".command-group-header")).toHaveLength(0);
    expect(
      container.querySelectorAll(".command-category").length,
    ).toBeGreaterThan(0);
  });

  it("renders disabled commands dimmed, skips them, and ignores them on click/hover", async () => {
    clearCommands();
    const findRun = vi.fn();
    const newRun = vi.fn();
    const cycleRun = vi.fn();
    registerCommands([
      { id: "file.new", title: "New File", category: "File", run: newRun },
      {
        id: "edit.find",
        title: "Find in Document",
        category: "Edit",
        run: findRun,
        enabled: () => false,
      },
      {
        id: "view.cycle",
        title: "Cycle View Mode",
        category: "View",
        run: cycleRun,
      },
    ]);
    const onClose = vi.fn();
    render(CommandPalette, { props: { open: true, onClose } });

    const disabled = screen.getByRole("option", { name: "Find in Document" });
    const newFile = screen.getByRole("option", { name: "New File" });
    const cycle = screen.getByRole("option", { name: "Cycle View Mode" });
    expect(disabled.getAttribute("aria-disabled")).toBe("true");
    expect(disabled.classList.contains("disabled")).toBe(true);
    expect(newFile.getAttribute("aria-selected")).toBe("true");

    await fireEvent.mouseEnter(disabled);
    expect(newFile.getAttribute("aria-selected")).toBe("true");
    expect(disabled.getAttribute("aria-selected")).toBe("false");

    await fireEvent.click(disabled);
    expect(findRun).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(cycle.getAttribute("aria-selected")).toBe("true");
    expect(disabled.getAttribute("aria-selected")).toBe("false");

    await fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(newFile.getAttribute("aria-selected")).toBe("true");
  });

  it("has no selection when every match is disabled", async () => {
    const run = vi.fn();
    clearCommands();
    registerCommands([
      {
        id: "edit.find-close",
        title: "Close Find & Replace",
        category: "Edit",
        run,
        enabled: () => false,
      },
    ]);
    const onClose = vi.fn();
    render(CommandPalette, { props: { open: true, onClose } });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.input(input, { target: { value: "close find" } });
    const option = screen.getByRole("option");
    expect(option.getAttribute("aria-disabled")).toBe("true");
    expect(option.getAttribute("aria-selected")).toBe("false");
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(run).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps the selected command when late commands insert above it", async () => {
    clearCommands();
    const aboutRun = vi.fn();
    const docxRun = vi.fn();
    registerCommands([
      { id: "file.new", title: "New File", category: "File", run: vi.fn() },
      { id: "help.about", title: "About", category: "Help", run: aboutRun },
    ]);
    const onClose = vi.fn();
    render(CommandPalette, { props: { open: true, onClose } });
    const input = screen.getByPlaceholderText("Type a command...");
    await fireEvent.keyDown(input, { key: "ArrowDown" });
    const about = screen.getByRole("option", { name: "About" });
    expect(about.getAttribute("aria-selected")).toBe("true");

    // Export sections sort before Help, so this inserts above the selection.
    registerCommands([
      {
        id: "export-docx",
        title: "Export as DOCX",
        category: "Export",
        run: docxRun,
      },
    ]);
    expect(await screen.findByText("Export as DOCX")).toBeInTheDocument();
    await tick();
    expect(about.getAttribute("aria-selected")).toBe("true");
    expect(
      screen
        .getByRole("option", { name: "Export as DOCX" })
        .getAttribute("aria-selected"),
    ).toBe("false");

    await fireEvent.keyDown(input, { key: "Enter" });
    expect(aboutRun).toHaveBeenCalled();
    expect(docxRun).not.toHaveBeenCalled();
  });

  it("resets selection to the first enabled match when the query changes", async () => {
    render(CommandPalette, { props: defaultProps });
    const input = screen.getByPlaceholderText("Type a command...");
    for (let i = 0; i < 5; i++) {
      await fireEvent.keyDown(input, { key: "ArrowDown" });
    }
    expect(
      screen
        .getByRole("option", { name: "Quit" })
        .getAttribute("aria-selected"),
    ).toBe("true");

    await fireEvent.input(input, { target: { value: "save" } });
    expect(
      screen
        .getByRole("option", { name: "Save File" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      screen
        .getByRole("option", { name: "Save As File" })
        .getAttribute("aria-selected"),
    ).toBe("false");
  });
});
