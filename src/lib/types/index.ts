export type ViewMode = "split" | "editor" | "viewer";

export type MarkdownLevel = "basic" | "github" | "advanced" | "custom";

/** Image resolution multiplier for rasterized ODT outputs (1×/96, 2×/192, 3×/288 DPI). */
export type OdtRasterResolution = 1 | 2 | 3 | 4;

/** Image resolution multiplier for rasterized DOCX outputs (math/diagrams/SVG fallbacks). */
export type DocxRasterResolution = 1 | 2 | 3 | 4;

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

export interface Settings {
  viewMode: ViewMode;
  editorFontSize: number;
  editorFontFamily: string;
  editorLineNumbers: boolean;
  editorWordWrap: boolean;
  viewerTheme: string;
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
  recentFiles: string[];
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
  /** Include frontmatter/skill card in ODT exports. */
  odtIncludeFrontmatter: boolean;
  /** Render math formulas as PNG images instead of native OMML equations. */
  docxRasterizeMath: boolean;
  /**
   * Render diagrams/SVG images as PNG-only. Default true — the
   * compatibility-safe default. Off = SVG + PNG fallback (svgBlip dual
   * embed) for sharper zoom in Word 2016+.
   */
  docxRasterizeSvg: boolean;
  /** Pixel-scale multiplier for rasterized DOCX images. */
  docxRasterResolution: DocxRasterResolution;
  /** Include frontmatter/skill card in DOCX exports. */
  docxIncludeFrontmatter: boolean;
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
}
