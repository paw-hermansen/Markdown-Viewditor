import { load as yamlLoad } from "js-yaml";

import type { Frontmatter, RenderResult } from "$lib/types";
import { analyzeTokens, type UsedFeature } from "$lib/utils/markdown-levels";
import {
  detectExtensions,
  loadExtensionsForContent,
  preRenderExtensionsForContent,
} from "$lib/extensions/registry";
import { filterExportSkipped } from "$lib/export/skip";
import { initMarkdownIt } from "./markdown-it-setup";
import { normalizeFootnoteLineMaps } from "./markdown-it-setup";

export interface RenderOptions {
  /**
   * Export/print rendering: drops `<!-- export: skip -->` regions from the
   * token stream (and therefore from the rendered HTML) — see
   * `src/lib/export/skip.ts`. The viewer always renders with
   * `forExport: false`: skip controls what leaves the document as output,
   * never what is on screen.
   */
  forExport?: boolean;
  /**
   * Heavy-work reporter for the render pipeline: extension pre-render
   * passes call it with the number of units of work they are about to do
   * (today: the Mermaid pre-render pass with its cache-missing diagram
   * count) so the caller can raise progress UI above the work. The viewer
   * raises its "Rendering…" overlay for two or more diagrams.
   */
  onHeavyRenderWork?: (pendingWork: number) => void;
}

export function extractFrontmatter(
  raw: string | undefined,
): Frontmatter | null {
  if (!raw || raw.trim().length === 0) return null;
  try {
    const parsed = yamlLoad(raw);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
    ) {
      return parsed as Frontmatter;
    }
  } catch (yamlError) {
    console.error("YAML frontmatter parse error:", yamlError);
  }
  return null;
}

export async function renderMarkdown(
  content: string,
  filePath?: string | null,
  options: RenderOptions = {},
): Promise<RenderResult> {
  if (content === null || content === undefined) {
    return {
      html: "<p>Error rendering markdown</p>",
      frontmatter: null,
      tokens: [],
    };
  }
  try {
    const parser = await initMarkdownIt();

    // Lazy-load extension plugins for this content. One detection scan per
    // render feeds both this and the pre-render pass below.
    const detected = detectExtensions(content);
    await loadExtensionsForContent(content, parser, detected);

    const env: {
      frontmatter?: string;
      filePath?: string;
      directives?: Map<number, Map<string, Record<string, unknown>>>;
      onHeavyRenderWork?: (pendingWork: number) => void;
    } = {};
    if (filePath) {
      env.filePath = filePath;
    }
    if (options.onHeavyRenderWork) {
      env.onHeavyRenderWork = options.onHeavyRenderWork;
    }
    let tokens = parser.parse(content, env);
    if (options.forExport) {
      tokens = filterExportSkipped(tokens, env);
    }
    normalizeFootnoteLineMaps(tokens, content);
    await preRenderExtensionsForContent(content, { tokens, env }, detected);
    const html = parser.renderer.render(tokens, parser.options, env);

    let frontmatter: Frontmatter | null = null;
    if (typeof env.frontmatter === "string") {
      frontmatter = extractFrontmatter(env.frontmatter);
    }

    return { html, frontmatter, tokens };
  } catch (error) {
    console.error("Markdown parse error:", error);
    return {
      html: "<p>Error rendering markdown</p>",
      frontmatter: null,
      tokens: [],
    };
  }
}

export async function analyzeContent(content: string): Promise<UsedFeature[]> {
  if (content === null || content === undefined) return [];
  try {
    const parser = await initMarkdownIt();
    await loadExtensionsForContent(content, parser);
    const env: Record<string, unknown> = {};
    const tokens = parser.parse(content, env);
    return analyzeTokens(tokens, env);
  } catch (error) {
    console.error("Markdown analyze error:", error);
    return [];
  }
}
