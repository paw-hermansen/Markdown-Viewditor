import type { AppThemeInfo } from "$lib/utils/diagram-colors";
import type { CodeBlockCollector } from "$lib/utils/code-block-copy";
import type { VisualCollector } from "$lib/utils/visual-source";

/**
 * The markdown-it render env shared by `parse`, the extension pre-render
 * passes, and `renderFence`. Extensions read the fields the parser and the
 * shared passes write (frontmatter, positional directives, the per-render
 * app-theme snapshots and the heavy-work reporter); plugins may write more
 * through the index signature. This replaces the `Record<string, unknown>`
 * env plus hand-rolled per-key shapes.
 */
export interface MarkdownRenderEnv {
  /** YAML frontmatter source captured by the front-matter plugin. */
  frontmatter?: string;
  /** Path of the rendered document (image href resolution, exports). */
  filePath?: string;
  /** Positional directive state per token index (directives.ts). */
  directives?: Map<number, Map<string, Record<string, unknown>>>;
  /**
   * Heavy-work reporter for the render pipeline (`RenderOptions.
   * onHeavyRenderWork` in markdown-render.ts): extension pre-render passes
   * call it with the number of units of work they are about to do so the
   * viewer can raise its "Rendering…" overlay above the work.
   */
  onHeavyRenderWork?: (pendingWork: number) => void;
  /**
   * App-theme snapshots taken once per render by the extension pre-render
   * passes (see `extensions/fence-render-cache.ts`): `mermaidAppTheme` and
   * `vegaLiteAppTheme`, so the fence renderers' cache lookups can never
   * disagree with the keys their pre-render pass filled.
   */
  mermaidAppTheme?: AppThemeInfo;
  vegaLiteAppTheme?: AppThemeInfo;
  /**
   * Viewer-only collection of code-block sources (`RenderOptions.
   * collectCodeBlocks`): renderers record code-producing fences/indented
   * blocks here and stamp their `<pre>` with a copy marker.
   */
  codeBlockCollector?: CodeBlockCollector;
  /**
   * Viewer-only collection of block-visual sources and resolved options
   * (`RenderOptions.collectVisuals`): renderers record successful math /
   * Mermaid / Vega-Lite / SMILES blocks here and stamp their wrapper with a
   * `data-visual-id` marker for the Viewer’s PNG download controller.
   */
  visualCollector?: VisualCollector;
  /** Plugins write additional per-render state here. */
  [key: string]: unknown;
}

/**
 * A lazy-loadable markdown-it extension. Extensions are detected in document
 * content, then their plugin + styles are loaded on first use and cached.
 */
export interface MarkdownExtension {
  /** Stable id, e.g. "katex", "mermaid", "abc-notation", "smiles" */
  id: string;

  /** Human-readable name for UI (status bar, settings) */
  label: string;

  /** Languages this extension handles in fenced code blocks, e.g. ["smiles", "smi"] */
  triggerLanguages?: string[];

  /**
   * Fence languages this extension renders as generated (non-text) content
   * through its own renderer path — content the user never reads as text
   * (KaTeX's `math` fences render via the markdown-it-katex fence renderer,
   * so they carry no `renderFence`). The visible projection excludes these
   * fences' content; find/replace then treats it as source-only, like other
   * generated content.
   */
  generatedFences?: string[];

  /**
   * Pre-scan raw markdown content for extension triggers.
   * Returns true if content MIGHT use this extension.
   * Should be fast (regex-based) — false positives are acceptable,
   * false negatives are not.
   */
  detect(content: string): boolean;

  /**
   * Lazily load and return the markdown-it plugin + options.
   * Called once; the system caches the loaded state.
   * Only needed for extensions that register markdown-it parser rules
   * (e.g. KaTeX's math_inline/math_block). Fence-only extensions skip this.
   */
  loadPlugin?(): Promise<MarkdownItPluginLoader>;

  /**
   * Lazily load and inject extension CSS into the document.
   * Called once; the system tracks injected stylesheets.
   */
  loadStyles?(): Promise<void>;

  /**
   * Post-registration hooks (e.g. KaTeX's makeDollarRulesBacktickSafe).
   * Called after the plugin is registered on the md instance.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  postRegister?(md: any): void;

  /**
   * Pre-render blocks that require async processing (e.g. mermaid diagrams).
   * Called after parsing, so extensions can use the final token stream and
   * parser environment (including positional directive state), but before
   * rendering begins. Extensions cache rendered output so renderFence can
   * return synchronously.
   */
  preRenderBlocks?(
    content: string,
    context: MarkdownPreRenderContext,
  ): Promise<void>;

  /**
   * Schema for per-block fence attributes parsed from {key=val} after
   * the info string. The shared fence-options utility uses this to
   * validate and coerce parsed values. Extensions declare their accepted
   * properties here; the fence renderer passes the result to renderFence.
   */
  fenceOptionsSchema?: FenceOptionSchema;

  /**
   * Render a fenced code block to HTML. Called by the extension-aware
   * fence renderer when the fence language matches this extension's
   * triggerLanguages. Return null to fall through to default rendering.
   *
   * @param content - The raw text content inside the fence
   * @param language - The language identifier (e.g. "smiles")
   * @param options - Parsed and validated fence attributes from {key=val},
   *                  or an empty object if none provided
   * @param env - The markdown-it render env shared with preRenderBlocks, so
   *              renderers can read per-render snapshots taken there (e.g.
   *              Mermaid's app-theme cache key)
   */
  renderFence?(
    content: string,
    language: string,
    options: Record<string, unknown>,
    env?: MarkdownRenderEnv,
  ): string | null;

  /**
   * Walk tokens and return which export assets are needed.
   * Only called for extensions detected in the document.
   */
  getExportAssets?(tokens: MdToken[]): ExportAsset[];
}

export interface MarkdownPreRenderContext {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tokens: any[];
  env: MarkdownRenderEnv;
}

/** Schema for a single fence attribute property. */
export interface FencePropertySchema {
  type: "string" | "number" | "boolean";
  default: string | number | boolean;
  values?: readonly string[];
  min?: number;
  max?: number;
  description?: string;
}

/** Schema mapping property names to their definitions. */
export type FenceOptionSchema = Record<string, FencePropertySchema>;

export interface MarkdownItPluginLoader {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  plugin: (md: any, ...params: any[]) => void;
  options?: unknown;
}

export interface ExportAsset {
  type: "css" | "font" | "image" | "svg";
  content?: string;
  path?: string;
  mimeType?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MdToken = any;
