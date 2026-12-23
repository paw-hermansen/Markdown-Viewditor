import type { Frontmatter } from "$lib/types";
import { deriveTitle } from "./frontmatter-card";
import {
  htmlHasMath,
  inlineCssAssets,
  inlineImages,
  stripKatexFontFaces,
} from "./assets";
import { addImageTitles } from "./image-title";
import { escapeHtml } from "$lib/utils/escape";
import { exportPageChromeCss, resolveViewerBackground } from "./page-chrome";

/**
 * Build a self-contained standalone HTML document from rendered viewer HTML.
 * Collects the same-origin stylesheets (app + theme + KaTeX + markdown),
 * inlines their `url(...)` font assets to data URIs, and inlines
 * `localimg://` / `asset://` image srcs. The result has no external
 * dependencies and can be opened offline.
 */

/** Collect cssText from every same-origin stylesheet currently in the document. */
export function collectStylesheets(cssTextFallback: string): string {
  if (typeof document === "undefined") return cssTextFallback;
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      // Cross-origin sheets throw on cssRules access; skip them.
      const rules = sheet.cssRules;
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        out.push(rule.cssText);
      }
    } catch {
      // Cross-origin or restricted; skip silently.
    }
  }
  return out.length > 0 ? out.join("\n") : cssTextFallback;
}

export interface BuildStandaloneHtmlOptions {
  /** Fetch implementation (overridable for tests). Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Tauri invoke implementation (overridable for tests). */
  invokeImpl?: (
    cmd: string,
    args?: Record<string, unknown>,
  ) => Promise<unknown>;
  /** Pre-collected CSS (used when document.styleSheets is unavailable, e.g. tests). */
  cssText?: string;
  /**
   * Pre-rendered frontmatter/skill card HTML. When provided, it is injected
   * at the top of the viewer-content div, before the markdown body. The HTML
   * is produced by `generateFrontmatterCardHtml()` from `frontmatter-card.ts`.
   */
  frontmatterCardHtml?: string;
  /**
   * Active theme's color-scheme type. Emitted as `data-theme="<themeType>"`
   * on the exported `<html>` so the inlined CSS's `[data-theme="light"]`
   * / `[data-theme="dark"]` selectors resolve correctly — without it,
   * `color-scheme: dark` from `:root` wins and native form controls (GFM
   * checkboxes) render dark even for light themes. Defaults to `"light"`,
   * which is the safe default for standalone shareable documents.
   */
  themeType?: "light" | "dark";
}

export async function buildStandaloneHtml(
  html: string,
  frontmatter: Frontmatter | null,
  fileName: string,
  options: BuildStandaloneHtmlOptions = {},
): Promise<{ html: string; warnings: string[] }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const warnings: string[] = [];

  // 1. Collect CSS from the live document (app + theme + KaTeX + markdown).
  const rawCss = collectStylesheets(options.cssText ?? "");

  // 2. Skip the ~300 KB KaTeX font bundle when the document has no math,
  //    then inline the url(...) font assets (woff2) into data URIs.
  const { value: inlinedCss, warnings: cssWarnings } = await inlineCssAssets(
    htmlHasMath(html) ? rawCss : stripKatexFontFaces(rawCss),
    fetchImpl,
  );
  warnings.push(...cssWarnings);

  // 3. Inline localimg:// / asset:// image srcs into data URIs.
  const { value: inlinedHtml, warnings: imgWarnings } = await inlineImages(
    html,
    fetchImpl,
    options.invokeImpl,
  );
  warnings.push(...imgWarnings);

  // 4. Mirror alt text into title so exported images keep their hover
  //    tooltip (the app's tooltip is custom JS, which isn't exported).
  const titledHtml = addImageTitles(inlinedHtml);

  // 5. Resolve viewer-content background for edge-to-edge bleed and build
  //    the page chrome (body padding + print reset).
  const pageChromeCss = exportPageChromeCss(resolveViewerBackground());

  const title = deriveTitle(frontmatter, fileName);

  const cardHtml = options.frontmatterCardHtml ?? "";
  const themeType = options.themeType ?? "light";

  const doc = buildHtmlShell({
    title,
    themeType,
    css: `${inlinedCss}${pageChromeCss}`,
    body: `${cardHtml}${titledHtml}`,
  });

  return { html: doc, warnings };
}

/** The exported page shell both HTML exports emit. */
export function buildHtmlShell(args: {
  title: string;
  themeType: "light" | "dark";
  /** The page CSS (already rewritten), including the page chrome. */
  css: string;
  body: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="${args.themeType}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(args.title)}</title>
<style>
${args.css}
</style>
</head>
<body>
<div class="viewer-content" id="viewer-content">
${args.body}
</div>
</body>
</html>
`;
}
