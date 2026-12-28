import type { Command } from "./registry.svelte";

type CommandCategory = Command["category"];

/**
 * Command palette ordering.
 *
 * Sections follow a fixed order; commands inside each section follow the
 * order the user sees in the app's own UI (toolbar left-to-right, menus,
 * status bar popovers, dialogs). Commands missing from a table fall back to
 * declaration order at the end of their section so new commands still show
 * up without a table edit.
 */
export const SECTION_ORDER: readonly CommandCategory[] = [
  "File",
  "Edit",
  "View",
  "Format",
  "Export",
  "Help",
];

const SECTION_IDS: Record<CommandCategory, readonly string[]> = {
  // Top toolbar left-to-right, then viewer toolbar, tab, settings, window.
  File: [
    "file.new",
    "file.open",
    "file.save",
    "file.save-as",
    "file.reload",
    "file.print",
    "tab.close",
    "settings.open",
    "palette.toggle",
    "window.close",
    "file.quit",
  ],
  // Undo/redo have no visible control; then FindBar controls left-to-right.
  Edit: [
    "edit.undo",
    "edit.redo",
    "edit.find",
    "edit.replace",
    "edit.find-prev",
    "edit.find-next",
    "edit.find-close",
  ],
  // Main chrome top-to-bottom, then the Settings dialog's toggles.
  View: [
    "view.cycle",
    "view.warnings",
    "tab.next",
    "tab.prev",
    "tab.moveLeft",
    "tab.moveRight",
    "view.zoom-out",
    "view.zoom-in",
    "view.zoom-reset",
    "view.toggle-word-wrap",
    "view.toggle-line-numbers",
  ],
  // EditorToolbar left-to-right, then the commands with no toolbar button.
  Format: [
    "edit.bold",
    "edit.italic",
    "edit.strikethrough",
    "edit.highlight",
    "edit.heading",
    "edit.link",
    "edit.image",
    "edit.code",
    "edit.bullet",
    "edit.numbered",
    "edit.task",
    "edit.quote",
    "edit.hr",
    "format.document",
    "format.paragraph",
  ],
  // Export has no static id table: it follows the "Export as…" menu, which
  // sorts by label. Keep the same comparator as ViewerToolbar.
  Export: [],
  Help: ["help.about"],
};

export interface CommandSection {
  category: CommandCategory;
  commands: Command[];
}

/**
 * Group commands into non-empty sections in display order. Used for the
 * palette's empty-query view.
 */
export function groupCommands(cmds: readonly Command[]): CommandSection[] {
  const sections: CommandSection[] = [];
  for (const category of SECTION_ORDER) {
    const inCategory = cmds.filter((cmd) => cmd.category === category);
    if (inCategory.length === 0) continue;

    let ordered: Command[];
    if (category === "Export") {
      ordered = [...inCategory].sort((a, b) => a.title.localeCompare(b.title));
    } else {
      const rank = new Map(SECTION_IDS[category].map((id, i) => [id, i]));
      const listed = inCategory
        .filter((cmd) => rank.has(cmd.id))
        .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
      const unlisted = inCategory.filter((cmd) => !rank.has(cmd.id));
      ordered = [...listed, ...unlisted];
    }
    sections.push({ category, commands: ordered });
  }
  return sections;
}

/**
 * Flat ranked results for a typed query: label matches first, then
 * category-only matches; central palette order decides inside each bucket.
 * An empty query returns [] — the palette renders grouped sections instead.
 */
export function searchCommands(
  cmds: readonly Command[],
  query: string,
): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const ordered = groupCommands(cmds).flatMap((section) => section.commands);
  const labelMatches: Command[] = [];
  const categoryMatches: Command[] = [];
  for (const cmd of ordered) {
    if (cmd.title.toLowerCase().includes(q)) {
      labelMatches.push(cmd);
    } else if (cmd.category.toLowerCase().includes(q)) {
      categoryMatches.push(cmd);
    }
  }
  return [...labelMatches, ...categoryMatches];
}
