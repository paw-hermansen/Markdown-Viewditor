import type MarkdownIt from "markdown-it";
import { resolveFenceTokenOptions } from "./fence-resolve";
import { isSourceOnlyFence, sourceHighlightLanguage } from "./fence-options";
import { listExtensions } from "./registry";
import { injectDataLine } from "$lib/utils/data-line";
import { collectCodeBlockHtml } from "$lib/utils/code-block-copy";

/**
 * Extension-aware fence renderer plugin. Always registered on the base md
 * instance. Delegates to extensions based on triggerLanguages.
 */
export function extensionFencePlugin(md: MarkdownIt): void {
  const defaultFence =
    md.renderer.rules.fence ||
    function (tokens, idx, options, _env, self) {
      return self.renderToken(tokens, idx, options);
    };

  md.renderer.rules.fence = function (tokens, idx, options, env, self) {
    const token = tokens[idx];
    const info = token.info.trim();
    const lang = info.split(/\s+/)[0].toLowerCase();

    // `{source}` is plugin-level: show the fence source instead of rendering
    // it. Skip extension dispatch entirely (so it never leaks into extension
    // option schemas) and fall through to the code renderer with the mapped
    // grammar language.
    if (isSourceOnlyFence(info)) {
      const sourceLang = sourceHighlightLanguage(info);
      if (!sourceLang) {
        const html = defaultFence(tokens, idx, options, env, self);
        return collectCodeBlockHtml(html, token.content, lang, env);
      }
      // Temporarily swap in the source grammar for the synchronous default
      // fence render, keeping the original attrs (`{source}`) so the
      // highlight wrapper still sees the source-only opt-out; restore the
      // original info afterwards because `renderMarkdown` returns these
      // same tokens to the exporters.
      const originalInfo = token.info;
      const attrs = info.slice(info.indexOf("{"));
      token.info = `${sourceLang} ${attrs}`;
      try {
        const html = defaultFence(tokens, idx, options, env, self);
        return collectCodeBlockHtml(html, token.content, lang, env);
      } finally {
        token.info = originalInfo;
      }
    }

    // Check loaded extensions for a fence renderer.
    for (const ext of listExtensions()) {
      if (ext.renderFence && ext.triggerLanguages?.includes(lang)) {
        // Resolve {key=val} attrs, positional directive state, and the
        // enclosing layout cell's fallbacks — the one shared resolution
        // path (fence-resolve.ts) that extension pre-render passes must
        // agree with.
        let mergedOpts: Record<string, unknown> = {};
        if (ext.fenceOptionsSchema) {
          mergedOpts = resolveFenceTokenOptions(
            token,
            env,
            idx,
            ext.id,
            ext.fenceOptionsSchema,
            { warn: true },
          );
        }

        const rendered = ext.renderFence(token.content, lang, mergedOpts, env);
        if (rendered !== null) {
          // Inject data-line into the first tag for scroll-sync.
          if (token.map) {
            return injectDataLine(rendered, token.map[0] + 1);
          }
          return rendered;
        }
      }
    }

    // Fall through to default: this is a real code block.
    const html =
      defaultFence(tokens, idx, options, env, self) ??
      self.renderToken(tokens, idx, options);
    return collectCodeBlockHtml(html, token.content, lang, env);
  };
}
