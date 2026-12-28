import MarkdownIt from "markdown-it";
import hljs from "highlight.js/lib/core";
import highlightjs from "markdown-it-highlightjs";
import taskLists from "markdown-it-task-lists";
import footnote from "markdown-it-footnote";
import anchor from "markdown-it-anchor";
import { convertFileSrc } from "@tauri-apps/api/core";
import { resolveLink } from "$lib/utils/path";
import { withDataLine } from "$lib/utils/data-line";
import { frontmatterRegion } from "$lib/utils/frontmatter";
import { loadHljsLanguages } from "$lib/highlight/load";
import mark from "markdown-it-mark";

import { directivePlugin } from "$lib/extensions/directives";
import { extensionFencePlugin } from "$lib/extensions/fence-plugin";
import { isSourceOnlyFence } from "$lib/extensions/fence-options";
import { registerBuiltinExtensions } from "$lib/extensions/builtins";
import { prettyHighlightedHtml } from "$lib/highlight/pretty/apply";
import { getPrettyMode } from "$lib/highlight/pretty/mode";
import { collectCodeBlockHtml } from "$lib/utils/code-block-copy";

// Highlight.js languages live in the shared registry
// (`$lib/highlight/registry`) and are registered by `loadHljsLanguages()`
// below — kept out of this module so tests load exactly the same set.

let md: MarkdownIt | null = null;
let mdInitialization: Promise<MarkdownIt> | null = null;

function createFrontmatterPlugin() {
  return function frontmatterPlugin(md: MarkdownIt) {
    md.block.ruler.before(
      "hr",
      "front_matter",
      function frontMatterRule(state, startLine, _endLine, silent) {
        // Shared detection with the editor's zone/lint extensions
        // (`$lib/utils/frontmatter`): blank lines before the opener are
        // allowed, the opener is `---` at column 0, the closer is the first
        // later line whose trimmed content is `---`.
        const region = frontmatterRegion(state.src);
        if (!region || region.firstLine !== startLine) return false;

        if (silent) return true;

        state.env.frontmatter = region.yaml;

        // Consume the frontmatter lines without emitting any token, so the
        // body HTML starts at the line after the closing delimiter.
        state.line = region.lastLine + 1;
        return true;
      },
      { alt: [] },
    );
  };
}

/**
 * Custom plugin to extract {#custom-id} from heading text.
 * If a heading ends with {#id}, that id is used as the heading's id attribute
 * and the {#id} text is removed from the displayed content.
 * This must be registered BEFORE markdown-it-anchor so the anchor plugin
 * reuses the existing id.
 */
function createCustomHeadingIdPlugin() {
  const CUSTOM_ID_RE = /\s*\{#([\w-]+)\}\s*$/;

  return function customHeadingIdPlugin(md: MarkdownIt) {
    md.core.ruler.push("custom_heading_id", function (state) {
      const tokens = state.tokens;
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].type !== "heading_open") continue;

        // The inline token with the heading text is the next token
        const inlineToken = tokens[i + 1];
        if (!inlineToken || inlineToken.type !== "inline") continue;

        const match = CUSTOM_ID_RE.exec(inlineToken.content);
        if (match) {
          const customId = match[1];
          // Set the id attribute on the heading_open token
          tokens[i].attrSet("id", customId);
          // Remove the {#id} from the displayed content
          inlineToken.content = inlineToken.content.slice(0, match.index);
          // Also update the children tokens if they exist
          if (inlineToken.children) {
            const lastChild =
              inlineToken.children[inlineToken.children.length - 1];
            if (lastChild && lastChild.type === "text") {
              const childMatch = CUSTOM_ID_RE.exec(lastChild.content);
              if (childMatch) {
                lastChild.content = lastChild.content.slice(
                  0,
                  childMatch.index,
                );
              }
            }
          }
        }
      }
    });
  };
}

/**
 * Collect/tag indented code blocks for the Viewer's copy control. Fenced
 * blocks are handled by `extensionFencePlugin`, which knows whether a fence
 * produced code or a diagram/chart.
 */
function createCodeBlockCollectionPlugin() {
  return function codeBlockCollectionPlugin(md: MarkdownIt) {
    const previous = md.renderer.rules.code_block;
    if (!previous) return;
    md.renderer.rules.code_block = function (tokens, idx, options, env, self) {
      const html = previous(tokens, idx, options, env, self);
      return collectCodeBlockHtml(html, tokens[idx].content, "", env);
    };
  };
}

function createLineNumbersPlugin() {
  return function lineNumbersPlugin(md: MarkdownIt) {
    // Rules that render their token via renderToken get the anchor as a
    // token attribute. list_item_open fills the gap between
    // bullet_list_open/ordered_list_open (which only tag the first line) and
    // the next block element, which can be many lines away for long lists
    // (e.g. Example.md's HTML/SVG bullet list spans 13 lines but only the
    // opening line was tagged).
    for (const ruleName of [
      "paragraph_open",
      "heading_open",
      "bullet_list_open",
      "ordered_list_open",
      "blockquote_open",
      "table_open",
      "hr",
      "list_item_open",
    ]) {
      withDataLine(md, ruleName);
    }

    // Rules that render their own HTML string get the anchor injected into
    // that string instead: the first tag of the default fence output is its
    // `<pre`.
    withDataLine(md, "fence", { strategy: "first-tag" });

    // The footnote plugin renders all footnote definitions as a single block
    // at the end of the document. Tag that block (its <section> — the middle
    // of its three opening tags) with a data-line anchored to the end of the
    // source so scroll-sync can map it correctly. The inner footnote content
    // is handled separately in renderMarkdown (its source-line maps are
    // stripped, since that content is rendered at the bottom rather than at
    // its original source location).
    withDataLine(md, "footnote_block_open", {
      strategy: { openingTag: '<section class="footnotes">' },
      fallback: (_tokens, _idx, options) =>
        (options.xhtmlOut
          ? '<hr class="footnotes-sep" />\n'
          : '<hr class="footnotes-sep">\n') +
        '<section class="footnotes">\n<ol class="footnotes-list">\n',
    });

    // Tag raw HTML blocks with data-line. html_block renders raw HTML
    // content (e.g. <details>, <svg>), so we wrap it in a <div
    // data-line="..."> since the raw HTML can't have attributes added to
    // it directly. This is safe because html_block is always block-level.
    withDataLine(md, "html_block", { strategy: "wrap" });
  };
}

/**
 * Resolve an image href against the base file's directory. Returns the
 * absolute local path if the href is a local-path reference (relative,
 * drive-absolute, UNC, or Unix-absolute); returns null for URLs (http(s):,
 * data:, asset:, blob:, etc.) so the caller can leave the src untouched.
 */
function tryResolveLocalPath(
  basePath: string,
  href: string,
): { isLocal: true; path: string } | { isLocal: false } {
  const resolved = resolveLink(basePath, href);
  if (resolved.kind === "local-path") {
    return { isLocal: true, path: resolved.path };
  }
  return { isLocal: false };
}

function resolveHtmlImagePaths(html: string, filePath: string): string {
  return html.replace(/<img\s[^>]*>/gi, (match) => {
    const srcMatch = match.match(/src=["']([^"']+)["']/i);
    if (!srcMatch) return match;

    const src = srcMatch[1];
    const altMatch = match.match(/alt=(["'])(.*?)\1/i);
    const altText = altMatch ? altMatch[2].trim() : "";
    const tooltip = (altText || src).replace(/"/g, "&quot;");

    let result = match;
    if (!src.match(/^(https?:\/\/|data:|asset:|blob:)/)) {
      const resolved = tryResolveLocalPath(filePath, src);
      if (resolved.isLocal) {
        result = result.replace(
          /src=["'][^"']+["']/i,
          `src="${convertFileSrc(resolved.path, "localimg")}"`,
        );
      }
    }

    return `<span class="img-tooltip-wrapper" data-tooltip="${tooltip}">${result}</span>`;
  });
}

function createLinkTooltipPlugin() {
  return function linkTooltipPlugin(md: MarkdownIt) {
    const defaultLinkOpen =
      md.renderer.rules.link_open ||
      function (tokens, idx, options, _env, self) {
        return self.renderToken(tokens, idx, options);
      };

    md.renderer.rules.link_open = function (tokens, idx, options, env, self) {
      const token = tokens[idx];
      const href = token.attrGet("href");
      if (href) {
        token.attrSet("data-href", href);
      }
      return defaultLinkOpen(tokens, idx, options, env, self);
    };
  };
}

function createLocalImagePlugin() {
  return function localImagePlugin(md: MarkdownIt) {
    const defaultImageRenderer =
      md.renderer.rules.image ||
      function (tokens, idx, options, _env, self) {
        return self.renderToken(tokens, idx, options);
      };

    md.renderer.rules.image = function (tokens, idx, options, env, self) {
      const token = tokens[idx];
      const srcIndex = token.attrIndex("src");

      const originalSrc = srcIndex >= 0 ? token.attrs![srcIndex][1] : "";

      if (srcIndex >= 0 && env.filePath) {
        const src = token.attrs![srcIndex][1];

        if (!src.match(/^(https?:\/\/|data:|asset:|blob:)/)) {
          const resolved = tryResolveLocalPath(env.filePath, src);
          if (resolved.isLocal) {
            token.attrs![srcIndex][1] = convertFileSrc(
              resolved.path,
              "localimg",
            );
          }
        }
      }

      const alt = (token.content || "").trim();
      const tooltip = alt || originalSrc;
      const imgHtml = defaultImageRenderer(tokens, idx, options, env, self);
      if (tooltip) {
        const escaped = tooltip.replace(/"/g, "&quot;");
        return `<span class="img-tooltip-wrapper" data-tooltip="${escaped}">${imgHtml}</span>`;
      }
      return imgHtml;
    };

    const defaultHtmlBlock =
      md.renderer.rules.html_block ||
      function (tokens, idx, _options, _env, self) {
        return self.renderToken(tokens, idx, _options);
      };

    md.renderer.rules.html_block = function (tokens, idx, options, env, self) {
      const token = tokens[idx];
      if (env.filePath) {
        token.content = resolveHtmlImagePaths(token.content, env.filePath);
      }
      return defaultHtmlBlock(tokens, idx, options, env, self);
    };

    const defaultHtmlInline =
      md.renderer.rules.html_inline ||
      function (tokens, idx, _options, _env, self) {
        return self.renderToken(tokens, idx, _options);
      };

    md.renderer.rules.html_inline = function (tokens, idx, options, env, self) {
      const token = tokens[idx];
      if (env.filePath) {
        token.content = resolveHtmlImagePaths(token.content, env.filePath);
      }
      return defaultHtmlInline(tokens, idx, options, env, self);
    };
  };
}

type MdToken = ReturnType<MarkdownIt["parse"]>[number];

export function normalizeFootnoteLineMaps(tokens: MdToken[], content: string) {
  // The footnote plugin pulls every `[^x]: ...` definition out of its source
  // location and re-renders all of them as a single block at the end of the
  // document. The inner tokens keep their original `.map` (pointing at the
  // definition's source line), which would tag the footnote content - rendered
  // at the bottom of the viewer - with a `data-line` from the middle of the
  // document. That makes the viewer's `line -> top` mapping non-monotonic and
  // breaks scroll-sync interpolation.
  //
  // Fix: strip those maps so footnote content carries no `data-line`, and
  // anchor the footnote block itself to the last source line so scrolling to
  // the end of the editor lines up with the rendered footnotes section.
  let inFootnotes = false;
  const lastLine = content.split("\n").length;
  for (const token of tokens) {
    if (token.type === "footnote_block_open") {
      inFootnotes = true;
      token.map = [lastLine - 1, lastLine - 1];
    } else if (token.type === "footnote_block_close") {
      inFootnotes = false;
    } else if (inFootnotes && token.map) {
      token.map = null;
    }
  }
}

/**
 * GitHub-style slugification: lowercase, spaces to hyphens, strip special chars.
 */
export function githubSlugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function initMarkdownIt(): Promise<MarkdownIt> {
  if (md) return md;

  if (!mdInitialization) {
    mdInitialization = (async () => {
      await loadHljsLanguages();
      await registerBuiltinExtensions();
      const parser = new MarkdownIt({
        html: true,
        linkify: true,
        typographer: true,
      })
        .use(createFrontmatterPlugin())
        .use(footnote)
        .use(directivePlugin)
        .use(createLineNumbersPlugin())
        .use(createCustomHeadingIdPlugin())
        .use(anchor, {
          slugify: githubSlugify,
          permalink: false,
          uniqueSlugStartIndex: 1,
          tabIndex: false,
        })
        .use(createLocalImagePlugin())
        .use(createLinkTooltipPlugin())
        .use(taskLists)
        .use(mark)
        .use(highlightjs, { hljs, auto: true, ignoreIllegals: true })
        .use(extensionFencePlugin)
        .use(createCodeBlockCollectionPlugin());
      // Pretty-symbol display applies to every rendered code fence/block
      // (Viewer and HTML/HTML-bundle exports serialize the same markup).
      const baseHighlight = parser.options.highlight;
      if (baseHighlight) {
        parser.options.highlight = (code, language, attrs) => {
          const normalized = language.trim().toLowerCase();
          // `{source}` fences always display raw source — never pretty
          // symbols, regardless of the global setting.
          const mode = isSourceOnlyFence(attrs) ? "off" : getPrettyMode();
          return prettyHighlightedHtml(
            baseHighlight(code, normalized, attrs),
            normalized,
            mode,
          );
        };
      }
      md = parser;
      return parser;
    })();
  }

  const initialization = mdInitialization;
  if (!initialization) throw new Error("MarkdownIt initialization failed");

  try {
    return await initialization;
  } catch (error) {
    if (mdInitialization === initialization) {
      mdInitialization = null;
    }
    throw error;
  }
}
