import { load as yamlLoad } from "js-yaml";

import type { Frontmatter, RenderResult } from "$lib/types";
import { analyzeTokens, type UsedFeature } from "$lib/utils/markdown-levels";
import {
  detectExtensions,
  loadExtensionsForContent,
  preRenderExtensionsForContent,
} from "$lib/extensions/registry";
import type { MarkdownRenderEnv } from "$lib/extensions/types";
import { filterExportSkipped } from "$lib/export/skip";
import { initMarkdownIt } from "./markdown-it-setup";
import { normalizeFootnoteLineMaps } from "./markdown-it-setup";
import { createCodeBlockCollector } from "./code-block-copy";
import { createVisualCollector } from "./visual-source";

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
   * passes (Mermaid and Vega-Lite, via the shared
   * `extensions/fence-render-cache.ts` pass) call it with the number of
   * fences they are about to (re)render so the caller can raise progress UI
   * above the work. The viewer raises its "Rendering…" overlay for two or
   * more units of work.
   */
  onHeavyRenderWork?: MarkdownRenderEnv["onHeavyRenderWork"];
  /**
   * Viewer-only: collect each code block's raw source and stamp its `<pre>`
   * with a copy marker. Off by default so exports/print HTML is unchanged.
   */
  collectCodeBlocks?: boolean;
  /**
   * Viewer-only: collect each block visual's source and resolved options
   * and stamp its wrapper with a `data-visual-id` marker for the PNG
   * download controller. Off by default so exports/print HTML is unchanged.
   */
  collectVisuals?: boolean;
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

    const env: MarkdownRenderEnv = {};
    if (filePath) {
      env.filePath = filePath;
    }
    if (options.onHeavyRenderWork) {
      env.onHeavyRenderWork = options.onHeavyRenderWork;
    }
    const codeBlockCollector = options.collectCodeBlocks
      ? createCodeBlockCollector()
      : undefined;
    if (codeBlockCollector) {
      env.codeBlockCollector = codeBlockCollector;
    }
    const visualCollector = options.collectVisuals
      ? createVisualCollector()
      : undefined;
    if (visualCollector) {
      env.visualCollector = visualCollector;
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

    return {
      html,
      frontmatter,
      tokens,
      ...(codeBlockCollector ? { codeBlocks: codeBlockCollector.blocks } : {}),
      ...(visualCollector ? { visuals: visualCollector.visuals } : {}),
    };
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
    const env: MarkdownRenderEnv = {};
    const tokens = parser.parse(content, env);
    return analyzeTokens(tokens, env);
  } catch (error) {
    console.error("Markdown analyze error:", error);
    return [];
  }
}
