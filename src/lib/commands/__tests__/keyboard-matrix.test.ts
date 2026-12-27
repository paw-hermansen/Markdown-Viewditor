// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  clearCommands,
  registerCommands,
  handleGlobalKeydown,
  getCommand,
  runCommand,
} from "../registry.svelte";
import { buildPageCommands, type PageCommandHandlers } from "../page-commands";

/**
 * Regression net for the keyboard matrix. Drives the *real* command table
 * (buildPageCommands) through the global matcher, pinning each binding's
 * current shift/alt semantics — including the quirks (Mod+N/O/R fire with
 * Shift held) that PR-15 preserved.
 */

function makeHandlers() {
  return {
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
  } satisfies PageCommandHandlers;
}

type H = ReturnType<typeof makeHandlers>;

function setup(mac = false): H {
  clearCommands();
  const h = makeHandlers();
  registerCommands(buildPageCommands(h, mac));
  return h;
}

function press(init: KeyboardEventInit): boolean {
  return handleGlobalKeydown(new KeyboardEvent("keydown", init), {});
}

describe("keyboard matrix", () => {
  beforeEach(() => setup());

  it.each([
    ["file.new", "KeyN", { ctrlKey: true }, "handleNew"],
    [
      "file.new (Shift quirk)",
      "KeyN",
      { ctrlKey: true, shiftKey: true },
      "handleNew",
    ],
    ["file.open", "KeyO", { ctrlKey: true }, "handleOpen"],
    [
      "file.open (Shift quirk)",
      "KeyO",
      { ctrlKey: true, shiftKey: true },
      "handleOpen",
    ],
    ["file.reload", "KeyR", { ctrlKey: true }, "handleReload"],
    [
      "file.reload (Shift quirk)",
      "KeyR",
      { ctrlKey: true, shiftKey: true },
      "handleReload",
    ],
    ["file.save-as", "KeyS", { ctrlKey: true, shiftKey: true }, "handleSaveAs"],
    ["settings.open", "Comma", { ctrlKey: true }, "handleSettings"],
  ] as const)("%s fires", (_label, code, mods, handler) => {
    const h = setup();
    press({ code, ...mods } as KeyboardEventInit);
    expect(h[handler]).toHaveBeenCalledTimes(1);
  });

  it("file.save fires on Ctrl+S but not Ctrl+Shift+S", () => {
    const h = setup();
    press({ code: "KeyS", ctrlKey: true });
    expect(h.handleSave).toHaveBeenCalledTimes(1);
    press({ code: "KeyS", ctrlKey: true, shiftKey: true });
    expect(h.handleSave).toHaveBeenCalledTimes(1); // not again
    expect(h.handleSaveAs).toHaveBeenCalledTimes(1);
  });

  it("file.new fires with Shift (quirk), not on a bare key", () => {
    const h = setup();
    press({ code: "KeyN", ctrlKey: true, shiftKey: true });
    expect(h.handleNew).toHaveBeenCalledTimes(1);
    press({ code: "KeyN" });
    expect(h.handleNew).toHaveBeenCalledTimes(1); // bare N does nothing
  });

  it("palette.toggle and file.print split on Shift", () => {
    const h = setup();
    press({ code: "KeyP", ctrlKey: true });
    expect(h.handlePrint).toHaveBeenCalledTimes(1);
    expect(h.togglePalette).not.toHaveBeenCalled();
    press({ code: "KeyP", ctrlKey: true, shiftKey: true });
    expect(h.togglePalette).toHaveBeenCalledTimes(1);
    expect(h.handlePrint).toHaveBeenCalledTimes(1);
  });

  it("tab.next / tab.prev split on Shift (Ctrl+Tab, also Cmd on macOS)", () => {
    const h = setup();
    press({ code: "Tab", ctrlKey: true });
    expect(h.nextTab).toHaveBeenCalledTimes(1);
    expect(h.prevTab).not.toHaveBeenCalled();
    press({ code: "Tab", ctrlKey: true, shiftKey: true });
    expect(h.prevTab).toHaveBeenCalledTimes(1);
    expect(h.nextTab).toHaveBeenCalledTimes(1);
    press({ code: "Tab" });
    expect(h.nextTab).toHaveBeenCalledTimes(1); // bare Tab is left alone
  });

  it("tab.next / tab.prev take Ctrl+PageDown/PageUp as aliases", () => {
    const h = setup();
    press({ code: "PageDown", ctrlKey: true });
    expect(h.nextTab).toHaveBeenCalledTimes(1);
    press({ code: "PageUp", ctrlKey: true });
    expect(h.prevTab).toHaveBeenCalledTimes(1);
    // Shift stays reserved for Move Tab Left/Right.
    press({ code: "PageDown", ctrlKey: true, shiftKey: true });
    expect(h.nextTab).toHaveBeenCalledTimes(1);
    expect(h.moveTabRight).toHaveBeenCalledTimes(1);
    press({ code: "PageUp", ctrlKey: true, shiftKey: true });
    expect(h.prevTab).toHaveBeenCalledTimes(1);
    expect(h.moveTabLeft).toHaveBeenCalledTimes(1);
  });

  it("tab.moveLeft / tab.moveRight fire on Ctrl+Shift+PageUp/PageDown", () => {
    // The move-tab keys of Firefox/Chrome/VS Code: reordering must not
    // switch tabs, and plain PageUp/PageDown stays free.
    const h = setup();
    press({ code: "PageUp", ctrlKey: true, shiftKey: true });
    expect(h.moveTabLeft).toHaveBeenCalledTimes(1);
    expect(h.nextTab).not.toHaveBeenCalled();
    press({ code: "PageDown", ctrlKey: true, shiftKey: true });
    expect(h.moveTabRight).toHaveBeenCalledTimes(1);
    press({ code: "PageUp" });
    press({ code: "PageDown", ctrlKey: true });
    expect(h.moveTabLeft).toHaveBeenCalledTimes(1);
    expect(h.moveTabRight).toHaveBeenCalledTimes(1);
  });

  it("tab.close fires on Ctrl+W, the browser chord (quit stays Ctrl+Q)", () => {
    const h = setup();
    press({ code: "KeyW", ctrlKey: true });
    expect(h.closeTab).toHaveBeenCalledTimes(1);
    press({ code: "KeyW", ctrlKey: true, shiftKey: true });
    expect(h.closeTab).toHaveBeenCalledTimes(1); // Shift+W stays free
    expect(h.handleCloseWindow).not.toHaveBeenCalled();
    expect(h.handleQuitAll).not.toHaveBeenCalled();
  });

  it("view.cycle requires Shift", () => {
    const h = setup();
    press({ code: "KeyV", ctrlKey: true });
    expect(h.cycleViewMode).not.toHaveBeenCalled();
    press({ code: "KeyV", ctrlKey: true, shiftKey: true });
    expect(h.cycleViewMode).toHaveBeenCalledTimes(1);
  });

  it("find and replace split on Mod+F / Mod+H, and neither takes Shift", () => {
    const h = setup();
    press({ code: "KeyF", ctrlKey: true });
    expect(h.handleFind).toHaveBeenCalledTimes(1);
    press({ code: "KeyF", ctrlKey: true, shiftKey: true });
    expect(h.handleFind).toHaveBeenCalledTimes(1); // not again
    press({ code: "KeyH", ctrlKey: true });
    expect(h.handleReplace).toHaveBeenCalledTimes(1);
    press({ code: "KeyH", ctrlKey: true, shiftKey: true });
    expect(h.handleReplace).toHaveBeenCalledTimes(1); // not again
  });

  it("find next / previous split on Shift+F3", () => {
    const h = setup();
    press({ code: "F3" });
    expect(h.handleFindNext).toHaveBeenCalledTimes(1);
    expect(h.handleFindPrev).not.toHaveBeenCalled();
    press({ code: "F3", shiftKey: true });
    expect(h.handleFindPrev).toHaveBeenCalledTimes(1);
    expect(h.handleFindNext).toHaveBeenCalledTimes(1);
  });

  it("edit.find-close fires on a bare Escape while find is open", () => {
    const h = setup();
    press({ key: "Escape" });
    expect(h.handleFindClose).toHaveBeenCalledTimes(1);
  });

  it("edit.find-close is gated on the find session and takes no modifiers", () => {
    const h = setup();
    h.isFindOpen.mockReturnValue(false);
    press({ key: "Escape" });
    expect(h.handleFindClose).not.toHaveBeenCalled();
    h.isFindOpen.mockReturnValue(true);
    press({ key: "Escape", shiftKey: true });
    press({ key: "Escape", altKey: true });
    press({ key: "Escape", ctrlKey: true });
    press({ key: "Escape", metaKey: true });
    expect(h.handleFindClose).not.toHaveBeenCalled();
    press({ key: "Escape" });
    expect(h.handleFindClose).toHaveBeenCalledTimes(1);
  });

  it("edit.find-close never steals an Escape another handler claimed", () => {
    const h = setup();
    // What focusTrap / popup / CodeMirror do when they own the key.
    const claimed = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
    });
    claimed.preventDefault();
    handleGlobalKeydown(claimed, {});
    expect(h.handleFindClose).not.toHaveBeenCalled();
  });

  it("macOS uses its own find chords (F3 and Cmd+H are system keys)", () => {
    const h = setup(true);
    press({ code: "KeyF", ctrlKey: true });
    expect(h.handleFind).toHaveBeenCalledTimes(1);
    // replace is Option+Cmd+F (Xcode / VS Code convention)
    press({ code: "KeyF", metaKey: true, altKey: true });
    expect(h.handleReplace).toHaveBeenCalledTimes(1);
    expect(h.handleFind).toHaveBeenCalledTimes(1); // Cmd+F still finds
    // next/previous are Cmd+G / Shift+Cmd+G
    press({ code: "KeyG", metaKey: true });
    expect(h.handleFindNext).toHaveBeenCalledTimes(1);
    press({ code: "KeyG", metaKey: true, shiftKey: true });
    expect(h.handleFindPrev).toHaveBeenCalledTimes(1);
    // the Windows/Linux chords stay unbound there
    press({ code: "KeyH", metaKey: true });
    expect(h.handleReplace).toHaveBeenCalledTimes(1);
    press({ code: "F3" });
    expect(h.handleFindNext).toHaveBeenCalledTimes(1);
  });

  it("undo / redo split on Shift, and redo also takes Ctrl+Y", () => {
    const h = setup();
    press({ code: "KeyZ", key: "z", ctrlKey: true });
    expect(h.handleUndo).toHaveBeenCalledTimes(1);
    expect(h.handleRedo).not.toHaveBeenCalled();
    press({ code: "KeyZ", key: "Z", ctrlKey: true, shiftKey: true });
    expect(h.handleRedo).toHaveBeenCalledTimes(1);
    expect(h.handleUndo).toHaveBeenCalledTimes(1);
    press({ code: "KeyY", key: "y", ctrlKey: true });
    expect(h.handleRedo).toHaveBeenCalledTimes(2);
    press({ code: "KeyZ", key: "z" });
    expect(h.handleUndo).toHaveBeenCalledTimes(1); // bare Z does nothing
  });

  it("zoom matches e.key symbols, not codes", () => {
    const h = setup();
    press({ code: "Equal", key: "=", ctrlKey: true });
    press({ code: "Equal", key: "+", ctrlKey: true, shiftKey: true });
    expect(h.zoomIn).toHaveBeenCalledTimes(2);
    press({ code: "Minus", key: "-", ctrlKey: true });
    press({ code: "Minus", key: "_", ctrlKey: true, shiftKey: true });
    expect(h.zoomOut).toHaveBeenCalledTimes(2);
    press({ code: "Digit0", key: "0", ctrlKey: true });
    expect(h.resetZoom).toHaveBeenCalledTimes(1);
  });

  it("zoom reset also matches Numpad0 reporting Insert", () => {
    const h = setup();
    press({ code: "Numpad0", key: "Insert", ctrlKey: true });
    expect(h.resetZoom).toHaveBeenCalledTimes(1);
  });

  it("format.document fires on Shift+Alt+F without mod", () => {
    const h = setup();
    press({ code: "KeyF", shiftKey: true, altKey: true });
    expect(h.handleFormatDocument).toHaveBeenCalledTimes(1);
  });

  it("format.paragraph fires on Shift+Alt+P without mod", () => {
    const h = setup();
    press({ code: "KeyP", shiftKey: true, altKey: true });
    expect(h.handleFormatParagraph).toHaveBeenCalledTimes(1);
    expect(h.handleFormatDocument).not.toHaveBeenCalled();
  });

  it("view.toggle-word-wrap fires on Alt+Z only, without mod or shift", () => {
    const h = setup();
    press({ code: "KeyZ", altKey: true });
    expect(h.handleToggleWordWrap).toHaveBeenCalledTimes(1);
    // Ctrl+Alt+Z, Alt+Shift+Z, and bare Z are all pinned off.
    press({ code: "KeyZ", altKey: true, ctrlKey: true });
    press({ code: "KeyZ", altKey: true, shiftKey: true });
    press({ code: "KeyZ" });
    expect(h.handleToggleWordWrap).toHaveBeenCalledTimes(1);
  });

  it("view.toggle-line-numbers is a palette command with no shortcut", async () => {
    const h = setup();
    const cmd = getCommand("view.toggle-line-numbers");
    expect(cmd?.title).toBe("Toggle Line Numbers");
    expect(cmd?.category).toBe("View");
    expect(cmd?.shortcut).toBeUndefined();
    await runCommand("view.toggle-line-numbers");
    expect(h.handleToggleLineNumbers).toHaveBeenCalledTimes(1);
  });

  it("help.about fires on F1, not with mod", () => {
    const h = setup();
    press({ code: "F1" });
    expect(h.handleAbout).toHaveBeenCalledTimes(1);
    press({ code: "F1", ctrlKey: true });
    expect(h.handleAbout).toHaveBeenCalledTimes(1);
  });

  it("settings.open fires on Ctrl+, only, without Shift or Alt", () => {
    const h = setup();
    press({ code: "Comma", ctrlKey: true });
    expect(h.handleSettings).toHaveBeenCalledTimes(1);
    // Bare Comma, Ctrl+Shift+, and Ctrl+Alt+, are all pinned off.
    press({ code: "Comma" });
    press({ code: "Comma", ctrlKey: true, shiftKey: true });
    press({ code: "Comma", ctrlKey: true, altKey: true });
    expect(h.handleSettings).toHaveBeenCalledTimes(1);
  });

  it("matchable:false editor commands never fire from the matcher", () => {
    const h = setup();
    press({ code: "KeyB", ctrlKey: true }); // edit.bold
    press({ code: "KeyX", ctrlKey: true, shiftKey: true }); // edit.strikethrough
    expect(h.handleFormat).not.toHaveBeenCalled();
  });

  it("guards block everything", () => {
    const h = setup();
    handleGlobalKeydown(
      new KeyboardEvent("keydown", { code: "KeyN", ctrlKey: true }),
      {
        isLoading: true,
      },
    );
    handleGlobalKeydown(
      new KeyboardEvent("keydown", { code: "KeyN", ctrlKey: true }),
      {
        exporting: true,
      },
    );
    handleGlobalKeydown(
      new KeyboardEvent("keydown", { code: "KeyN", ctrlKey: true }),
      {
        modalOpen: true,
      },
    );
    expect(h.handleNew).not.toHaveBeenCalled();
  });
});
