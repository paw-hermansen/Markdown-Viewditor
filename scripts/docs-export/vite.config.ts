/**
 * Vite config for the docs-export harness (scripts/docs-export/).
 *
 * A standalone Vite app — deliberately not a SvelteKit route, so nothing of
 * it ships with the desktop app. It compiles the app's own `src/lib` render
 * and export pipeline and serves it to the Playwright runner in
 * `scripts/build-docs.mjs`.
 */
import { defineConfig, type Connect, type Plugin } from "vite";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const harnessDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(harnessDir, "../..");

/**
 * `/__localfile?path=...` — serves local files as base64 text for the
 * harness's `read_file_as_base64` invoke shim (the Tauri IPC call the export
 * pipeline uses to inline local images). Paths are confined to the repo.
 */
function localFilePlugin(): Plugin {
  return {
    name: "docs-export-localfile",
    configureServer(server) {
      const handler: Connect.NextHandleFunction = (req, res) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const filePath = url.searchParams.get("path") ?? "";
        const resolved = path.resolve(filePath);
        if (
          resolved !== repoRoot &&
          !resolved.startsWith(repoRoot + path.sep)
        ) {
          res.statusCode = 403;
          res.end("outside repository");
          return;
        }
        try {
          res.setHeader("content-type", "text/plain");
          res.end(fs.readFileSync(resolved).toString("base64"));
        } catch {
          res.statusCode = 404;
          res.end("not found");
        }
      };
      server.middlewares.use("/__localfile", handler);
    },
  };
}

export default defineConfig({
  root: harnessDir,
  plugins: [localFilePlugin()],
  resolve: {
    alias: [
      // Exports run at nominal zoom 1.0 (withNominalZoom in +page.svelte);
      // the stub keeps the Svelte-runes store out of this plain Vite build.
      {
        find: /^\$lib\/stores\/zoom\.svelte$/,
        replacement: path.join(harnessDir, "zoom-stub.ts"),
      },
      { find: /^\$lib/, replacement: path.resolve(repoRoot, "src/lib") },
      // Same alias as the app's vite.config.ts.
      { find: /^katex$/, replacement: "katex/dist/katex.mjs" },
    ],
  },
  server: {
    fs: { allow: [repoRoot] },
  },
});
