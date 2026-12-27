import type { Command, CommandShortcut } from "./registry.svelte";
import { isMacPlatform } from "$lib/utils/keyboard";

/**
 * The app's command table, extracted from `+page.svelte` so the keyboard
 * matrix can be driven by tests against the *real* table (not a duplicate).
 *
 * Handlers are passed in as thunks (zero-argument invocation, keeping the
 * MouseEvent-as-path fix structural).
 */
export interface PageCommandHandlers {
  handleNew: () => void;
  handleOpen: () => void;
  handleSave: () => void;
  handleSaveAs: () => void;
  handleReload: () => void;
  /** Close this window (dismissed for good while other windows remain). */
  handleCloseWindow: () => void;
  /** Quit the app: every open window is restored at the next start. */
  handleQuitAll: () => void;
  handlePrint: () => void;
  togglePalette: () => void;
  cycleViewMode: () => void;
  nextTab: () => void;
  prevTab: () => void;
  /** Reorder the active tab (Ctrl+Shift+PageUp/PageDown). */
  moveTabLeft: () => void;
  moveTabRight: () => void;
  /** Close the active tab (Ctrl+W). */
  closeTab: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  handleFormatDocument: () => void;
  handleFormatParagraph: () => void;
  /** Toggle soft word wrap in the editor (Alt+Z). */
  handleToggleWordWrap: () => void;
  /** Toggle editor gutter line numbers. */
  handleToggleLineNumbers: () => void;
  handleAbout: () => void;
  handleSettings: () => void;
  /** Find & replace in the active document (any view mode). */
  handleFind: () => void;
  handleReplace: () => void;
  handleFindNext: () => void;
  handleFindPrev: () => void;
  /** Close the find & replace session (Escape, whatever has focus). */
  handleFindClose: () => void;
  /** Gate for `edit.find-close`: Escape only acts while find is open. */
  isFindOpen: () => boolean;
  /** Document history (works whatever pane has focus). */
  handleUndo: () => void;
  handleRedo: () => void;
  /** Editor formatting (CodeMirror handles the actual key). */
  handleFormat: (format: string) => void;
  /** Open the "latest warnings" log popover (toolbar ⚠ indicator). */
  handleShowWarnings: () => void;
}

export function buildPageCommands(
  h: PageCommandHandlers,
  mac: boolean = isMacPlatform(),
): Command[] {
  // macOS has its own conventions here — and its system owns the Windows
  // chords: F3 is Mission Control, ⌘H is Hide. There, replace is ⌥⌘F and
  // next/previous are ⌘G / ⇧⌘G (Xcode, VS Code, Safari).
  const findReplaceShortcut: CommandShortcut = mac
    ? { code: "KeyF", mod: true, alt: true }
    : { code: "KeyH", mod: true, shift: false };
  const findNextShortcut: CommandShortcut = mac
    ? { keys: ["g"], code: "KeyG", mod: true, shift: false }
    : { code: "F3", shift: false };
  const findPrevShortcut: CommandShortcut = mac
    ? { keys: ["g"], code: "KeyG", mod: true, shift: true }
    : { code: "F3", shift: true };
  return [
    // ── app commands (matchable: the global keydown matcher fires these) ──
    {
      id: "file.new",
      title: "New File",
      category: "File",
      shortcut: { code: "KeyN", mod: true, shift: "any" },
      run: h.handleNew,
    },
    {
      id: "file.open",
      title: "Open File",
      category: "File",
      shortcut: { code: "KeyO", mod: true, shift: "any" },
      run: h.handleOpen,
    },
    {
      id: "file.save",
      title: "Save",
      category: "File",
      shortcut: { code: "KeyS", mod: true, shift: false },
      run: h.handleSave,
    },
    {
      id: "file.save-as",
      title: "Save As",
      category: "File",
      shortcut: { code: "KeyS", mod: true, shift: true },
      run: h.handleSaveAs,
    },
    {
      id: "file.reload",
      title: "Reload from Disk",
      category: "File",
      shortcut: { code: "KeyR", mod: true, shift: "any" },
      run: h.handleReload,
    },
    {
      id: "file.quit",
      title: "Quit All",
      category: "File",
      shortcut: { code: "KeyQ", mod: true, shift: false },
      run: h.handleQuitAll,
    },
    {
      // No keyboard shortcut: Ctrl+Shift+W would shadow the Ctrl+W tab
      // chord (see tab.close below), and the titlebar ✕ is the primary
      // way to close a window.
      id: "window.close",
      title: "Close Window",
      category: "File",
      run: h.handleCloseWindow,
    },
    {
      id: "file.print",
      title: "Print",
      category: "File",
      shortcut: { code: "KeyP", mod: true, shift: false },
      run: h.handlePrint,
    },
    {
      // Browsers' Ctrl+W — the app quits on Ctrl+Q, so this is safe here.
      id: "tab.close",
      title: "Close Tab",
      category: "File",
      shortcut: { code: "KeyW", mod: true, shift: false },
      run: h.closeTab,
    },
    {
      id: "palette.toggle",
      title: "Command Palette",
      category: "File",
      shortcut: { code: "KeyP", mod: true, shift: true },
      run: h.togglePalette,
    },
    {
      id: "view.cycle",
      title: "Cycle View Mode",
      category: "View",
      shortcut: { code: "KeyV", mod: true, shift: true },
      run: h.cycleViewMode,
    },
    {
      id: "view.toggle-word-wrap",
      title: "Toggle Word Wrap",
      category: "View",
      // Alt+Z (the VS Code convention). mod/shift pinned off so
      // Ctrl+Alt+Z and Alt+Shift+Z do not toggle too.
      shortcut: { code: "KeyZ", alt: true, mod: false, shift: false },
      run: h.handleToggleWordWrap,
    },
    {
      id: "view.toggle-line-numbers",
      title: "Toggle Line Numbers",
      category: "View",
      run: h.handleToggleLineNumbers,
    },
    {
      id: "tab.next",
      title: "Next Tab",
      category: "View",
      note: "or Ctrl+PageDown",
      shortcut: {
        code: "Tab",
        mod: true,
        shift: false,
        // The standard alternate (browsers, IDEs). Shift stays off:
        // Ctrl+Shift+PageDown is Move Tab Right.
        alias: { code: "PageDown", mod: true, shift: false },
      },
      run: h.nextTab,
    },
    {
      id: "tab.prev",
      title: "Previous Tab",
      category: "View",
      note: "or Ctrl+PageUp",
      shortcut: {
        code: "Tab",
        mod: true,
        shift: true,
        // Shift stays off: Ctrl+Shift+PageUp is Move Tab Left.
        alias: { code: "PageUp", mod: true, shift: false },
      },
      run: h.prevTab,
    },
    {
      // Firefox/Chrome/VS Code's move-tab keys.
      id: "tab.moveLeft",
      title: "Move Tab Left",
      category: "View",
      shortcut: { code: "PageUp", mod: true, shift: true },
      run: h.moveTabLeft,
    },
    {
      id: "tab.moveRight",
      title: "Move Tab Right",
      category: "View",
      shortcut: { code: "PageDown", mod: true, shift: true },
      run: h.moveTabRight,
    },
    {
      id: "view.zoom-in",
      title: "Zoom In",
      category: "View",
      note: "or =",
      shortcut: { keys: ["+", "="], mod: true, shift: "any" },
      run: h.zoomIn,
    },
    {
      id: "view.zoom-out",
      title: "Zoom Out",
      category: "View",
      shortcut: { keys: ["-", "_"], mod: true, shift: "any" },
      run: h.zoomOut,
    },
    {
      id: "view.zoom-reset",
      title: "Reset Zoom",
      category: "View",
      shortcut: { keys: ["0"], code: "Numpad0", mod: true, shift: "any" },
      run: h.resetZoom,
    },
    {
      id: "edit.find",
      title: "Find in Document",
      category: "Edit",
      // alt: false keeps ⌥⌘F for Replace on macOS.
      shortcut: { code: "KeyF", mod: true, shift: false, alt: false },
      run: h.handleFind,
    },
    {
      id: "edit.replace",
      title: "Replace in Document",
      category: "Edit",
      note: "toggles the replace row",
      shortcut: findReplaceShortcut,
      run: h.handleReplace,
    },
    {
      id: "edit.find-next",
      title: "Find Next",
      category: "Edit",
      shortcut: findNextShortcut,
      run: h.handleFindNext,
    },
    {
      id: "edit.find-prev",
      title: "Find Previous",
      category: "Edit",
      shortcut: findPrevShortcut,
      run: h.handleFindPrev,
    },
    {
      // Escape is the dismissal key for the whole app: dialogs, popovers and
      // the editor (selection collapse) claim it first via preventDefault,
      // and the registry skips claimed events — so this closes find from
      // anywhere, but never steals the key from a more specific layer.
      id: "edit.find-close",
      title: "Close Find & Replace",
      category: "Edit",
      note: "works whatever has focus",
      shortcut: { keys: ["Escape"], mod: false, shift: false, alt: false },
      enabled: h.isFindOpen,
      run: h.handleFindClose,
    },
    {
      id: "edit.undo",
      title: "Undo",
      category: "Edit",
      note: "works in every view mode",
      shortcut: { keys: ["z"], mod: true, shift: false },
      run: h.handleUndo,
    },
    {
      id: "edit.redo",
      title: "Redo",
      category: "Edit",
      note: "or Ctrl+Y",
      // Listed keys win over the code match so Mod+Y counts too; Mod+Z
      // reaches this command only with Shift, since undo (above) takes the
      // plain chord first.
      shortcut: { code: "KeyZ", keys: ["y"], mod: true, shift: "any" },
      run: h.handleRedo,
    },
    {
      id: "format.document",
      title: "Format Document",
      category: "Format",
      shortcut: { code: "KeyF", shift: true, alt: true },
      run: h.handleFormatDocument,
    },
    {
      id: "format.paragraph",
      title: "Format Current Paragraph",
      category: "Format",
      shortcut: { code: "KeyP", shift: true, alt: true },
      run: h.handleFormatParagraph,
    },
    {
      id: "help.about",
      title: "About",
      category: "Help",
      shortcut: { code: "F1", mod: false, shift: false },
      run: h.handleAbout,
    },
    {
      // The platform-standard app-settings chord (macOS ⌘, and the
      // cross-platform convention). alt: false pins ⌥ off — omitted, the
      // matcher would let Ctrl+Alt+, through too.
      id: "settings.open",
      title: "Settings",
      category: "File",
      shortcut: { code: "Comma", mod: true, shift: false, alt: false },
      run: h.handleSettings,
    },
    {
      id: "view.warnings",
      title: "Latest Warnings",
      category: "View",
      run: h.handleShowWarnings,
    },

    // ── editor formatting (matchable: false — CodeMirror owns the binding) ──
    {
      id: "edit.bold",
      title: "Bold",
      category: "Format",
      matchable: false,
      shortcut: { code: "KeyB", mod: true, shift: false },
      run: () => h.handleFormat("bold"),
    },
    {
      id: "edit.italic",
      title: "Italic",
      category: "Format",
      matchable: false,
      shortcut: { code: "KeyI", mod: true, shift: false },
      run: () => h.handleFormat("italic"),
    },
    {
      id: "edit.strikethrough",
      title: "Strikethrough",
      category: "Format",
      matchable: false,
      shortcut: { code: "KeyX", mod: true, shift: true },
      run: () => h.handleFormat("strikethrough"),
    },
    {
      id: "edit.highlight",
      title: "Highlight",
      category: "Format",
      matchable: false,
      shortcut: { code: "KeyM", mod: true, shift: true },
      run: () => h.handleFormat("highlight"),
    },
    {
      id: "edit.heading",
      title: "Heading",
      category: "Format",
      matchable: false,
      shortcut: { code: "KeyH", mod: true, shift: true },
      run: () => h.handleFormat("heading"),
    },
    {
      id: "edit.link",
      title: "Link",
      category: "Format",
      matchable: false,
      shortcut: { code: "KeyK", mod: true, shift: false },
      run: () => h.handleFormat("link"),
    },
    {
      id: "edit.image",
      title: "Image",
      category: "Format",
      matchable: false,
      shortcut: { code: "KeyI", mod: true, shift: true },
      run: () => h.handleFormat("image"),
    },
    {
      id: "edit.code",
      title: "Code",
      category: "Format",
      matchable: false,
      note: "toggles",
      shortcut: { code: "KeyE", mod: true, shift: false },
      run: () => h.handleFormat("code"),
    },
    {
      id: "edit.bullet",
      title: "Bullet List",
      category: "Format",
      matchable: false,
      shortcut: { code: "Digit8", mod: true, shift: true },
      run: () => h.handleFormat("bullet"),
    },
    {
      id: "edit.numbered",
      title: "Numbered List",
      category: "Format",
      matchable: false,
      shortcut: { code: "Digit7", mod: true, shift: true },
      run: () => h.handleFormat("numbered"),
    },
    {
      id: "edit.task",
      title: "Task List",
      category: "Format",
      matchable: false,
      run: () => h.handleFormat("task"),
    },
    {
      id: "edit.quote",
      title: "Blockquote",
      category: "Format",
      matchable: false,
      run: () => h.handleFormat("quote"),
    },
    {
      id: "edit.hr",
      title: "Horizontal Rule",
      category: "Format",
      matchable: false,
      run: () => h.handleFormat("hr"),
    },
  ];
}
