import { describe, it, expect } from "vitest";
import type { Command } from "../registry.svelte";
import { groupCommands, searchCommands } from "../palette-order";

function make(
  id: string,
  category: Command["category"],
  title: string = id,
): Command {
  return { id, title, category, run: () => {} };
}

describe("command palette ordering", () => {
  it("orders sections in the fixed order", () => {
    const commands = [
      make("help.about", "Help"),
      make("export-docx", "Export", "Export as DOCX"),
      make("view.cycle", "View"),
      make("edit.find-next", "Edit", "Find Next"),
      make("format.document", "Format"),
      make("file.save", "File"),
    ];
    expect(groupCommands(commands).map((section) => section.category)).toEqual([
      "File",
      "Edit",
      "View",
      "Format",
      "Export",
      "Help",
    ]);
  });

  it("orders commands inside a section by the central table", () => {
    const commands = [
      make("file.quit", "File"),
      make("file.print", "File"),
      make("file.new", "File"),
      make("view.zoom-reset", "View"),
      make("view.cycle", "View"),
    ];
    const sections = groupCommands(commands);
    expect(sections.map((section) => section.category)).toEqual([
      "File",
      "View",
    ]);
    expect(sections[0].commands.map((cmd) => cmd.id)).toEqual([
      "file.new",
      "file.print",
      "file.quit",
    ]);
    expect(sections[1].commands.map((cmd) => cmd.id)).toEqual([
      "view.cycle",
      "view.zoom-reset",
    ]);
  });

  it("appends unlisted commands to the end of their section in declaration order", () => {
    const commands = [
      make("custom.second", "File", "Second"),
      make("file.save", "File", "Save"),
      make("custom.first", "File", "First"),
    ];
    const [file] = groupCommands(commands);
    expect(file.commands.map((cmd) => cmd.id)).toEqual([
      "file.save",
      "custom.second",
      "custom.first",
    ]);
  });

  it("sorts Export commands alphabetically by label, like the Export as… menu", () => {
    const commands = [
      make("export-pdf", "Export", "Export as PDF"),
      make("export-docx", "Export", "Export as DOCX"),
      make("export-bundle", "Export", "Export as HTML Bundle"),
      make("export-odt", "Export", "Export as ODT"),
      make("export-html", "Export", "Export as HTML"),
    ];
    const labels = groupCommands(commands).map((section) =>
      section.commands.map((cmd) => cmd.title),
    );
    expect(labels[0]).toEqual([
      "Export as DOCX",
      "Export as HTML",
      "Export as HTML Bundle",
      "Export as ODT",
      "Export as PDF",
    ]);
  });

  it("skips empty sections", () => {
    const sections = groupCommands([
      make("file.save", "File"),
      make("help.about", "Help"),
    ]);
    expect(sections.map((section) => section.category)).toEqual([
      "File",
      "Help",
    ]);
  });

  it("searches label matches first, then category matches, in palette order", () => {
    const commands = [
      make("file.save-as", "File", "Save As"),
      make("file.save", "File", "Save"),
      make("file.print", "File", "Print"),
      make("file.quit", "File", "Quit"),
      make("file.new", "File", "New File"),
      make("view.cycle", "View", "Cycle View Mode"),
    ];
    expect(searchCommands(commands, "").length).toBe(0);
    expect(searchCommands(commands, "save").map((cmd) => cmd.id)).toEqual([
      "file.save",
      "file.save-as",
    ]);
    expect(searchCommands(commands, "file").map((cmd) => cmd.id)).toEqual([
      "file.new",
      "file.save",
      "file.save-as",
      "file.print",
      "file.quit",
    ]);
  });
});
