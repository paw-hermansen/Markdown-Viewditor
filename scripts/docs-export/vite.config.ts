/**
 * Vite config for the docs-export harness (scripts/docs-export/).
 *
 * A standalone Vite app — deliberately not a SvelteKit route, so nothing of
 * it ships with the desktop app. It compiles the app's own `src/lib` render
 * and export pipeline and serves it to the Playwright runners in
 * `scripts/build-docs.mjs`, `scripts/build-readme-assets.mjs` and
 * `testing/tools/review-runner/run.mjs`.
 *
 * Dev-server routes (the harness's Tauri-IPC seams — see main.ts):
 *
 * - `GET /__localfile?path=…`  — local files as base64 (`read_file_as_base64`)
 * - `POST /__save?path=…`     — artifact writes (`write_file[_binary]`),
 *   confined to the review runner's output directory (`MDV_REVIEW_OUT`)
 * - `POST /__compile`         — Typst → PDF via the `examples/compile-typst`
 *   CLI (`MDV_COMPILE_BIN`), the same core the app's `compile_typst_pdf`
 *   runs
 * - `POST /__rasterize`       — SVG → PNG via the same CLI (`rasterize_svg`)
 */
import { defineConfig, type Connect, type Plugin } from "vite";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const harnessDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(harnessDir, "../..");

/** Where `/__save` may write artifacts (the review runner's out dir). */
function reviewOutDir(): string {
  return path.resolve(
    process.env.MDV_REVIEW_OUT ??
      path.join(repoRoot, "testing/tools/review-runner/out"),
  );
}

/** The review runner's compile/rasterize backend (built once per run). */
function compileBin(): string | null {
  const bin = process.env.MDV_COMPILE_BIN;
  return bin ? path.resolve(bin) : null;
}

function inside(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent + path.sep);
}

function readBody(req: Connect.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(
  res: Parameters<Connect.NextHandleFunction>[1],
  status: number,
  value: unknown,
): void {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(value));
}

/** Run the compile CLI once per request; returns its parsed stdout. */
function runCompileCli(request: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const bin = compileBin();
    if (!bin) {
      reject(
        new Error("MDV_COMPILE_BIN is not set (build examples/compile-typst)"),
      );
      return;
    }
    const reqFile = path.join(
      os.tmpdir(),
      `mdv-review-req-${process.pid}-${Date.now()}.json`,
    );
    fs.writeFileSync(reqFile, JSON.stringify(request));
    const child = spawn(bin, [reqFile], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (c: Buffer) => (out += c.toString()));
    child.stderr.on("data", (c: Buffer) => (err += c.toString()));
    child.on("close", (code) => {
      fs.rmSync(reqFile, { force: true });
      if (code !== 0) {
        reject(new Error(err.trim() || `compile-typst exited ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(out));
      } catch (e) {
        reject(new Error(`compile-typst returned invalid JSON: ${e}`));
      }
    });
    child.on("error", reject);
  });
}

/**
 * `/__localfile?path=...` — serves local files as base64 text for the
 * harness's `read_file_as_base64` invoke shim (the Tauri IPC call the export
 * pipeline uses to inline local images). Paths are confined to the repo.
 */
function localFilePlugin(): Plugin {
  return {
    name: "docs-export-localfile",
    configureServer(server) {
      const handler: Connect.NextHandleFunction = (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const route = url.pathname;

        // ── POST /__save?path=… — artifact writes ───────────────────────
        if (route === "/__save" && req.method === "POST") {
          const filePath = path.resolve(url.searchParams.get("path") ?? "");
          const outRoot = reviewOutDir();
          if (!inside(filePath, outRoot)) {
            res.statusCode = 403;
            res.end("outside output directory");
            return;
          }
          void readBody(req).then((body) => {
            try {
              fs.mkdirSync(path.dirname(filePath), { recursive: true });
              fs.writeFileSync(filePath, body);
              res.statusCode = 200;
              res.end("ok");
            } catch (e) {
              res.statusCode = 500;
              res.end(String(e));
            }
          });
          return;
        }

        // ── POST /__compile / /__rasterize — Rust compile CLI ────────────
        if (
          (route === "/__compile" || route === "/__rasterize") &&
          req.method === "POST"
        ) {
          void readBody(req)
            .then((body) => {
              const payload = JSON.parse(body.toString());
              if (route === "/__compile") {
                const savePath = path.resolve(String(payload.savePath ?? ""));
                if (!inside(savePath, reviewOutDir())) {
                  throw new Error("compile savePath outside output directory");
                }
                return runCompileCli({
                  action: "compile",
                  main: payload.main,
                  files: payload.files,
                  savePath,
                  pinClock: payload.pinClock ?? null,
                });
              }
              return runCompileCli({
                action: "rasterize",
                svg: payload.svg,
                width: payload.width,
                height: payload.height,
                scale: payload.scale,
              });
            })
            .then((result) => sendJson(res, 200, result))
            .catch((e) => sendJson(res, 500, { error: String(e) }));
          return;
        }

        // ── GET /__localfile?path=… — base64 file reads ──────────────────
        if (route !== "/__localfile") {
          next();
          return;
        }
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
      server.middlewares.use(handler);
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
      // `setHarnessZoom` powers the review runner's zoom-leak gate.
      {
        find: /^\$lib\/stores\/zoom\.svelte$/,
        replacement: path.join(harnessDir, "zoom-stub.ts"),
      },
      // Runnes stores the export path reads; stubs mirror their surface
      // (see stubs/*.ts and main.ts's seam list).
      {
        find: /^\$lib\/export\/registry\.svelte$/,
        replacement: path.join(harnessDir, "stubs/registry.ts"),
      },
      {
        find: /^\$lib\/stores\/file\.svelte$/,
        replacement: path.join(harnessDir, "stubs/file.ts"),
      },
      {
        find: /^\$lib\/stores\/viewer\.svelte$/,
        replacement: path.join(harnessDir, "stubs/viewer.ts"),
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
