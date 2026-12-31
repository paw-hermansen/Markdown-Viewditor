/**
 * Markdown block-visual download metadata.
 *
 * The Viewer’s “Download as PNG” action re-renders a visual from its
 * original source, never from the DOM (themes, labels and scale can all
 * differ from what a DOM capture would produce). Like `code-block-copy.ts`,
 * collection is opt-in at render time and the renderer stamps its generated
 * block with a numeric marker (`data-visual-id="<id>"`); default renders and
 * every exporter stay byte-for-byte unchanged.
 */

export type VisualKind =
  "math" | "mermaid" | "vega-lite" | "smiles" | (string & {});

export interface VisualSource {
  /** Unique within one render (the DOM is replaced wholesale on re-render). */
  id: number;
  kind: VisualKind;
  /** Fence or TeX source exactly as rendered. */
  source: string;
  /**
   * Final resolved options used by the on-screen render (schema defaults,
   * fence attrs, directives and cell fallbacks already merged), so a
   * standalone re-render reproduces the visual.
   */
  options: Record<string, unknown>;
  /** Document path at render time (Vega-Lite local image href base). */
  filePath?: string | null;
  /** Mermaid layout width used on screen; pins standalone re-renders. */
  renderWidthPx?: number;
  /** Enclosing layout cell content scale for math (font-size multiplier). */
  cellScale?: number;
}

export interface VisualCollector {
  readonly visuals: VisualSource[];
  /** Record one rendered visual and return its marker id. */
  add(meta: Omit<VisualSource, "id">): number;
}

/** Structural surface renderers need to record a visual. */
export interface VisualRenderEnv {
  visualCollector?: VisualCollector;
}

export function createVisualCollector(): VisualCollector {
  const visuals: VisualSource[] = [];
  return {
    visuals,
    add(meta) {
      const id = visuals.length;
      visuals.push({ ...meta, id });
      return id;
    },
  };
}

/** Human-readable noun phrase for accessible names and dialog titles. */
export function visualKindLabel(kind: VisualKind): string {
  switch (kind) {
    case "math":
      return "math formula";
    case "mermaid":
      return "Mermaid diagram";
    case "vega-lite":
      return "Vega-Lite chart";
    case "smiles":
      return "SMILES structure";
    default:
      return "visual";
  }
}

/** File-name token for the suggested `<document>-<kind>.png` name. */
export function visualFileKind(kind: VisualKind): string {
  switch (kind) {
    case "math":
      return "math";
    case "mermaid":
      return "mermaid";
    case "vega-lite":
      return "vega-lite";
    case "smiles":
      return "smiles";
    default:
      return (
        String(kind)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "visual"
      );
  }
}

const FIRST_OPENING_TAG = /<([a-zA-Z][\w-]*)(?=[\s/>])/;

/**
 * Stamp the first opening tag of rendered visual HTML with
 * `data-visual-id="<id>"`. Idempotent; returns the HTML unchanged when it has
 * no opening tag.
 */
export function markVisualHtml(html: string, id: number): string {
  const match = FIRST_OPENING_TAG.exec(html);
  if (!match || match.index === undefined) return html;
  const firstTag = html.slice(match.index).match(/^[^>]*>/)?.[0] ?? "";
  if (/\bdata-visual-id\s*=/i.test(firstTag)) return html;
  const insertAt = match.index + match[0].length;
  return (
    html.slice(0, insertAt) + ` data-visual-id="${id}"` + html.slice(insertAt)
  );
}

/**
 * Record a rendered visual and stamp its HTML marker when collection is on.
 * No-op (returns `html` unchanged) when the render has no collector.
 */
export function recordVisualHtml(
  html: string,
  meta: Omit<VisualSource, "id">,
  env?: VisualRenderEnv,
): string {
  const collector = env?.visualCollector;
  if (!collector) return html;
  const id = collector.add(meta);
  return markVisualHtml(html, id);
}
