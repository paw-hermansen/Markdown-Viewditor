import type MarkdownIt from "markdown-it";
import { resolveFenceTokenOptions } from "./fence-resolve";
import { listExtensions } from "./registry";
import { injectDataLine } from "$lib/utils/data-line";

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

    // Fall through to default.
    return (
      defaultFence(tokens, idx, options, env, self) ??
      self.renderToken(tokens, idx, options)
    );
  };
}
