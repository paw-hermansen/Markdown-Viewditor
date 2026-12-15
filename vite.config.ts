import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig, type Plugin } from "vite";

/**
 * Drop Rollup's `UNUSED_EXTERNAL_IMPORT` warning.
 *
 * Svelte 5's *server* compiler output omits `$effect` bodies (effects never run
 * during SSR), so an npm import used only inside `$effect` — `setDiagnostics`
 * in Editor.svelte, `getVersion` in AboutDialog.svelte — is left unreferenced
 * in the SSR/prerender chunk. SvelteKit externalizes node_modules there, so
 * Rollup reports each one even though the client bundle Tauri ships uses them
 * normally. The warning is only ever a prerender artifact.
 *
 * Nothing is lost by suppressing it: `npm run lint` runs eslint's
 * `no-unused-vars` over `.svelte` script blocks, so a genuinely unused import
 * already fails CI.
 *
 * This has to be a plugin `config` hook rather than `build.rollupOptions.onwarn`
 * in the config object: SvelteKit's own `config` hook (which runs `order: "pre"`)
 * installs an `onwarn`, and Vite's config merge lets a plugin-supplied function
 * replace a config-supplied one. Running `order: "post"` puts us after
 * SvelteKit's so we can chain it instead of clobbering it.
 */
function ignoreUnusedExternalImports(): Plugin {
  return {
    name: "mv:ignore-unused-external-imports",
    config: {
      order: "post",
      handler(config) {
        const inherited = config.build?.rollupOptions?.onwarn;
        return {
          build: {
            rollupOptions: {
              onwarn(warning, defaultHandler) {
                if (warning.code === "UNUSED_EXTERNAL_IMPORT") return;
                if (inherited) inherited(warning, defaultHandler);
                else defaultHandler(warning);
              },
            },
          },
        };
      },
    },
  };
}

export default defineConfig({
  plugins: [sveltekit(), ignoreUnusedExternalImports()],
  clearScreen: false,
  resolve: {
    // @vscode/markdown-it-katex is CJS and does require("katex"), which
    // resolves to katex's CJS build (dist/katex.js) while app code imports
    // the ESM build (dist/katex.mjs) — two module instances and a second,
    // unused ~270 KB copy of KaTeX core in the bundle. Point every bare
    // "katex" at the ESM build so there is exactly one copy. (The plugin's
    // own katex is only a fallback — the app injects memoizedKatex.)
    alias: [{ find: /^katex$/, replacement: "katex/dist/katex.mjs" }],
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
    fs: {
      // Dev-only diagnostic harnesses under testing/tools (e.g.
      // raster-bench) import app modules through the dev server. Extend
      // SvelteKit's allow list (Vite concatenates arrays) so they load.
      allow: ["testing/tools"],
    },
  },
  build: {
    assetsInlineLimit: (filePath: string) => {
      if (/\.(woff2?|ttf|otf)$/.test(filePath)) return false;
      return undefined;
    },
  },
});
