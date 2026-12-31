export type ViewMode = "split" | "editor" | "viewer";

export type MarkdownLevel = "basic" | "github" | "advanced" | "custom";

/** How aggressively code-block source forms render as math symbols. */
export type PrettyMode = "off" | "names" | "names+operators";

/** Image resolution multiplier for rasterized ODT outputs (1×/96, 2×/192, 3×/288 DPI). */
export type OdtRasterResolution = 1 | 2 | 3 | 4;

/** Image resolution multiplier for rasterized DOCX outputs (math/diagrams/SVG fallbacks). */
export type DocxRasterResolution = 1 | 2 | 3 | 4;

/** Image resolution multiplier for downloaded block-visual PNGs. */
export type ImageRasterResolution = 1 | 2 | 3 | 4;

/**
 * Visual style of PDF output (print + Export PDF, shared): the current
 * viewer theme, or the neutral Printer Friendly style — always, or only
 * when the viewer's page background is dark. See
 * `$lib/export/output-style.ts`.
 */
export type PdfOutputStyle = "theme" | "neutral-dark" | "neutral-always";

/**
 * Header/footer furniture of PDF output (print + Export PDF, shared):
 * none, footer page numbers, or full (header title + date + footer page
 * numbers). See `$lib/export/header-footer.ts`.
 */
export type PdfHeaderFooterMode = "none" | "pages" | "full";

export interface FileInfo {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
}

/** A file tab restored on the next start (see `Settings.openTabs`). */
export interface PersistedTab {
  path: string;
  viewMode: ViewMode;
  splitRatio: number;
}

/**
 * One window's persisted session, keyed by window label ("main", "doc-N")
 * in `Settings.windowSessions`. Each window has its own tabs and view
 * settings — the same file can be open in two windows with different
 * themes.
 */
export interface WindowSession {
  /** File tabs open at exit (untitled tabs are not persisted). */
  openTabs: PersistedTab[];
  /** Index into `openTabs` of the active tab. */
  activeTab: number;
  /** Viewer theme of this window (a name from the global theme catalog). */
  theme: string;
  /** App zoom of this window (1 = 100%). */
  zoom: number;
}

/**
 * The tabs one window restores at startup — the tab half of a
 * `WindowSession`. Captured from the loaded session the moment settings are
 * applied, because `Settings.openTabs` is the *live* mirror and does not
 * survive the first tab-persist write (see `stores/settings.svelte.ts`).
 */
export type SessionSnapshot = Pick<WindowSession, "openTabs" | "activeTab">;

export interface Settings {
  viewMode: ViewMode;
  editorFontSize: number;
  editorFontFamily: string;
  editorLineNumbers: boolean;
  editorWordWrap: boolean;
  viewerTheme: string;
  /**
   * Pretty-symbol display for code blocks (`$lib/highlight/pretty`): known
   * source forms render as their math symbols (`Nat` → `ℕ`) inside matching
   * highlight spans. The source and the editor always keep the real text.
   */
  prettySymbols: PrettyMode;
  splitRatio: number;
  lastOpenedFile: string | null;
  /**
   * Per-window sessions by window label. The flat `viewerTheme`,
   * `openTabs`, `activeTab` and `zoomLevel` fields below stay the *live*
   * values of this window and are persisted into its own session slot; on
   * disk they mirror the `main` session so pre-multi-window versions still
   * read their own shape (see the migration contract in
   * `.opencode/plans/multi-window.md`).
   */
  windowSessions: Record<string, WindowSession>;
  /** File tabs open at exit (untitled tabs are not persisted). */
  openTabs: PersistedTab[];
  /** Index into `openTabs` of the active tab. */
  activeTab: number;
  markdownLevel: MarkdownLevel;
  enabledFeatures: string[];
  exportConfirmDismissed: boolean;
  /** Render math formulas as PNG images instead of editable MathML formulas. */
  odtRasterizeMath: boolean;
  /** Render all SVGs (inline, `<img>`, markdown image) as PNG images instead of vector SVG. */
  odtRasterizeSvg: boolean;
  /** Pixel-scale multiplier for rasterized images (applies only when rasterization is on). */
  odtRasterResolution: OdtRasterResolution;
  /** Automatically check for app updates on startup. */
  autoCheckUpdates: boolean;
  /** Include frontmatter/skill card in HTML exports. */
  htmlIncludeFrontmatter: boolean;
  /** Include frontmatter/skill card in HTML Bundle exports. */
  htmlBundleIncludeFrontmatter: boolean;
  /** Include frontmatter/skill card in PDF exports. */
  pdfIncludeFrontmatter: boolean;
  /** Last-chosen PDF output style (Export PDF dialog). */
  pdfOutputStyle: PdfOutputStyle;
  /**
   * Last-chosen output style of the Print dialog — remembered separately
   * from the Export PDF choice. Unset = not chosen yet: it then follows
   * `pdfOutputStyle` (seeded and persisted under its own name on first
   * use — see `option-settings.ts`).
   */
  printOutputStyle?: PdfOutputStyle;
  /** Print dialog's frontmatter-card choice — seeded from `pdfIncludeFrontmatter` on first use. */
  printIncludeFrontmatter?: boolean;
  /** Print dialog's header/footer choice — seeded from `pdfHeaderFooter` on first use. */
  printHeaderFooter?: PdfHeaderFooterMode;
  /** Last-chosen PDF header/footer mode (print + Export PDF dialog). */
  pdfHeaderFooter: PdfHeaderFooterMode;
  /** Include frontmatter/skill card in ODT exports. */
  odtIncludeFrontmatter: boolean;
  /**
   * Keep the document's diagram themes in ODT exports (Mermaid): on —
   * diagrams export as the document resolves them (stock pins as pinned,
   * the quiet/tinted schemes from a fixed printer-friendly light palette);
   * off — every diagram renders in Mermaid's light default theme.
   */
  odtDiagramThemes: boolean;
  /** Render math formulas as PNG images instead of native OMML equations. */
  docxRasterizeMath: boolean;
  /**
   * Persisted meaning: render diagrams/SVG images as PNG-only. Default true
   * — the compatibility-safe default. Off = SVG + PNG fallback (svgBlip dual
   * embed) for sharper zoom in Word 2016+. The export dialog presents the
   * inverse as "Keep vector SVG" (`docx.vectorSvg`, see option-settings.ts)
   * so existing saved choices keep their meaning.
   */
  docxRasterizeSvg: boolean;
  /** Pixel-scale multiplier for rasterized DOCX images. */
  docxRasterResolution: DocxRasterResolution;
  /** Include frontmatter/skill card in DOCX exports. */
  docxIncludeFrontmatter: boolean;
  /** Keep the document's diagram themes in DOCX exports (Mermaid) — see `odtDiagramThemes`. */
  docxDiagramThemes: boolean;
  /** Pixel-scale multiplier for downloaded block-visual PNGs (Viewer “Download as PNG”). */
  imageRasterResolution: ImageRasterResolution;
  /** Download block-visual PNGs with a transparent background instead of the app theme background. */
  imageTransparentBackground: boolean;
  /** App-wide zoom level (1 = 100%), applied via the webview's page zoom. */
  zoomLevel: number;
}

export interface EditorState {
  content: string;
  cursorLine: number;
  cursorCol: number;
  wordCount: number;
}

export interface ViewerState {
  theme: string;
}

export interface Frontmatter {
  name?: string;
  description?: string;
  license?: string;
  [key: string]: unknown;
}

export interface RenderResult {
  html: string;
  frontmatter: Frontmatter | null;
  tokens: import("markdown-it/lib/token.mjs").default[];
  /**
   * Raw source of every code block rendered as code, in document order.
   * Present only when renderMarkdown was called with `collectCodeBlocks`.
   */
  codeBlocks?: import("$lib/utils/code-block-copy").CodeBlockSource[];
  /**
   * Source and resolved options of every rendered block visual, in document
   * order. Present only when renderMarkdown was called with `collectVisuals`.
   */
  visuals?: import("$lib/utils/visual-source").VisualSource[];
}
