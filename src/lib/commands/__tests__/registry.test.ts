// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  registerCommands,
  clearCommands,
  listCommands,
  getCommand,
  runCommand,
  commandTitle,
  handleGlobalKeydown,
} from "../registry.svelte";

describe("command registry", () => {
  beforeEach(() => clearCommands());

  it("registers and lists commands", () => {
    registerCommands([
      { id: "a", title: "A", category: "File", run: () => {} },
    ]);
    expect(listCommands()).toHaveLength(1);
    expect(getCommand("a")?.title).toBe("A");
  });

  it("runCommand calls run with zero arguments", async () => {
    const run = vi.fn();
    registerCommands([{ id: "b", title: "B", category: "File", run }]);
    await runCommand("b");
    expect(run).toHaveBeenCalledWith();
  });

  it("runCommand respects enabled", async () => {
    const run = vi.fn();
    registerCommands([
      { id: "c", title: "C", category: "File", run, enabled: () => false },
    ]);
    await runCommand("c");
    expect(run).not.toHaveBeenCalled();
  });

  it("matcher uses e.code for letters", () => {
    const run = vi.fn();
    registerCommands([
      {
        id: "d",
        title: "D",
        category: "File",
        shortcut: { code: "KeyN", mod: true, shift: "any" },
        run,
      },
    ]);
    const e = new KeyboardEvent("keydown", { code: "KeyN", ctrlKey: true });
    const handled = handleGlobalKeydown(e, {});
    expect(handled).toBe(true);
    expect(run).toHaveBeenCalled();
  });

  it("skips keys another handler already prevented", () => {
    const run = vi.fn();
    registerCommands([
      {
        id: "claimed",
        title: "Claimed",
        category: "Edit",
        shortcut: { code: "KeyZ", mod: true, shift: "any" },
        run,
      },
    ]);
    const e = new KeyboardEvent("keydown", {
      code: "KeyZ",
      ctrlKey: true,
      cancelable: true,
    });
    e.preventDefault(); // e.g. CodeMirror's history already ran
    expect(handleGlobalKeydown(e, {})).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("matcher uses e.key for zoom symbols incl Numpad0", () => {
    const run = vi.fn();
    registerCommands([
      {
        id: "z",
        title: "Z",
        category: "View",
        shortcut: { keys: ["0"], code: "Numpad0", mod: true, shift: "any" },
        run,
      },
    ]);
    const e = new KeyboardEvent("keydown", {
      code: "Numpad0",
      key: "Insert",
      ctrlKey: true,
    });
    expect(handleGlobalKeydown(e, {})).toBe(true);
    expect(run).toHaveBeenCalled();
  });

  it("guard blocks when loading", () => {
    const run = vi.fn();
    registerCommands([
      {
        id: "g",
        title: "G",
        category: "File",
        shortcut: { code: "KeyN", mod: true, shift: "any" },
        run,
      },
    ]);
    const e = new KeyboardEvent("keydown", { code: "KeyN", ctrlKey: true });
    expect(handleGlobalKeydown(e, { isLoading: true })).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("commandTitle note localization", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
    });
    clearCommands();
  });

  /** Mirrors edit.redo: a shortcut whose note embeds a "Ctrl" modifier label. */
  function registerRedo(): void {
    registerCommands([
      {
        id: "redo-test",
        title: "Redo",
        category: "Edit",
        shortcut: { code: "KeyZ", mod: true, shift: true },
        note: "or Ctrl+Y",
        run: () => {},
      },
    ]);
  }

  it("keeps the note's Ctrl on non-macOS", () => {
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)" },
      configurable: true,
    });
    registerRedo();
    expect(commandTitle("redo-test")).toBe("Redo (Ctrl+Shift+Z, or Ctrl+Y)");
  });

  it("localizes the note's Ctrl to ⌘ on macOS", () => {
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
      configurable: true,
    });
    registerRedo();
    expect(commandTitle("redo-test")).toBe("Redo (⌘⇧Z, or ⌘Y)");
    expect(commandTitle("redo-test")).not.toContain("Ctrl");
  });
});

describe("shortcut label punctuation", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
    });
    clearCommands();
  });

  function registerSettings(): void {
    registerCommands([
      {
        id: "settings.open",
        title: "Settings",
        category: "File",
        shortcut: { code: "Comma", mod: true, shift: false, alt: false },
        run: () => {},
      },
    ]);
  }

  it("renders punctuation key codes as their character on non-macOS", () => {
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)" },
      configurable: true,
    });
    registerSettings();
    expect(commandTitle("settings.open")).toBe("Settings (Ctrl+,)");
  });

  it("localizes the modifier on macOS while keeping the punctuation label", () => {
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
      configurable: true,
    });
    registerSettings();
    expect(commandTitle("settings.open")).toBe("Settings (⌘,)");
  });
});
