import type { Frontmatter } from "$lib/types";
import type Token from "markdown-it/lib/token.mjs";

/**
 * Input handed to an exporter. `markdown` is the raw source; `html` is the
 * already-rendered viewer HTML (the export pipeline reuses the Viewer's
 * rendered output so what you see is what you get); `frontmatter` is the
 * parsed frontmatter (for `<title>`); `fileName` is the current file's base
 * name *with* extension (`Rendering-All.md`) — save-name suggestions and the
 * document-title fallback both strip the extension (`defaultSavePath` and
 * `deriveTitle`); `options` carries the per-export options the user picked in
 * the confirmation dialog (or the persisted defaults if the dialog was
 * dismissed).
 */
export interface ExportContext {
  markdown: string;
  html: string;
  frontmatter: Frontmatter | null;
  fileName: string;
  tokens: Token[];
  /**
   * The document's own path (null for unsaved documents) — the single
   * source for relative link/image resolution inside the export. Filled at
   * the flow entry points; the engines' build contexts carry it down.
   */
  filePath?: string | null;
  /** Exporter-specific options resolved by the user in the confirmation dialog. */
  options?: Record<string, unknown>;
}

/** Result of running an exporter. */
export interface ExportResult {
  /** Path saved to, when applicable (HTML exporter). Empty for print paths. */
  savedPath?: string;
  /** Non-fatal warnings surfaced to the user (e.g. an image that failed to inline). */
  warnings: string[];
}

/* ──────────────────── Per-exporter option groups ─────────────────────── */

/** A single option the user can toggle/pick in the confirmation dialog. */
export interface OptionDef {
  /** Stable id (e.g. `odt.rasterizeMath`). Exporter reads `current[id]`. */
  id: string;
  label: string;
  /** Optional helper text shown under the control. */
  hint?: string;
  kind: "toggle" | "select";
  /** Initial value (must match the option's actual type). */
  value: unknown;
  /** Choices for `kind: "select"`. */
  choices?: { value: unknown; label: string }[];
  /**
   * Predicate that disables the control based on other options' current
   * values. Used to grey out the resolution picker when no rasterization
   * is active.
   */
  disabledWhen?: (current: Record<string, unknown>) => boolean;
}

/** A group of related options shown under a small heading in the dialog. */
export interface OptionGroup {
  id: string;
  label: string;
  options: OptionDef[];
}

/**
 * Save-dialog file filter. Its first extension is the suggested one for the
 * default file name.
 */
export interface SaveFilter {
  name: string;
  extensions: string[];
}

/**
 * An exporter registers itself with the registry; the UI picks up the list
 * automatically. Adding a new format = one file + one registration.
 */
export interface Exporter {
  id: string;
  label: string;
  /** Short description shown in the export dropdown menu (e.g. "Standalone webpage"). */
  description?: string;
  /** Title of the export confirmation dialog and of the result toasts ("Export ODT"). */
  dialogTitle: string;
  /**
   * The theme the exported document follows: "viewer" copies the current
   * viewer theme, "neutral" renders a fixed neutral document theme. The
   * confirmation dialog states which.
   */
  themeKind: "viewer" | "neutral";
  /**
   * The output carries the viewer's background as its page background — the
   * confirmation dialog raises the dark-ink warning when that background is
   * dark.
   */
  darkBackgroundAware?: boolean;
  /** Save-dialog file filter. */
  filter: SaveFilter;
  /**
   * Optional option groups shown in the confirmation dialog. Empty array
   * (or omitted) = "no options for this export". Each exporter declares
   * its own options; adding new ones = one entry here + a read in the
   * exporter body.
   */
  optionGroups?: (ctx: ExportContext) => OptionGroup[];
  /** Run the export. Returns warnings; surfaces fatal errors via throw. */
  export(ctx: ExportContext): Promise<ExportResult>;
}
