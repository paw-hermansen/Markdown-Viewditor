/**
 * Docs-export harness entry.
 *
 * Renders one markdown file with the app's own pipeline — `renderMarkdown`
 * (all extensions: KaTeX, mhchem, Mermaid, Vega-Lite, SMILES, layout) and
 * `buildStandaloneHtml` (the Export-as-HTML builder) — and returns the
 * standalone HTML. Driven by `scripts/build-docs.mjs` and
 * `scripts/build-readme-assets.mjs` through Playwright.
 *
 * `exportDoc` additionally runs a **real exporter** (the production
 * `exporters/*` modules through the registry) so
 * `testing/tools/review-runner` can produce the whole S7 export matrix
 * headlessly — the artifacts are what the app writes, byte for byte,
 * because only the IPC seams below are replaced:
 *
 * - `window.__TAURI_INTERNALS__` implements every command the render and
 *   export pipelines call: `read_file_as_base64` (via the harness
 *   dev-server's `/__localfile` route), `plugin:dialog|save` (the runner's
 *   armed output path — `null` simulates a cancelled dialog),
 *   `write_file` / `write_file_binary` (via `/__save`),
 *   `compile_typst_pdf` (via `/__compile`, backed by the Rust
 *   `examples/compile-typst` CLI — the same `compile_typst_to_bytes_at`
 *   core the app runs) and `rasterize_svg` (via `/__rasterize`, the same
 *   `rasterize_svg_sync` core). `convertFileSrc` produces the same
 *   `localimg://localhost/<encoded>` shape the app uses.
 * - `$lib/stores/zoom.svelte` is aliased to `zoom-stub.ts` (exports run at
 *   nominal zoom 1.0; `setHarnessZoom` exists for the zoom-leak gate).
 * - `$lib/export/registry.svelte`, `$lib/stores/file.svelte` and
 *   `$lib/stores/viewer.svelte` are aliased to `stubs/` — runes modules a
 *   plain Vite build cannot compile. Each stub mirrors the real module's
 *   export-path surface and is armed from the payload below.
 */

// ---------------------------------------------------------------------------
// Tauri shim — installed before anything calls into @tauri-apps/api.
// ---------------------------------------------------------------------------

interface TauriInternals {
  invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>;
  convertFileSrc(filePath: string, protocol?: string): string;
}

/**
 * The path `plugin:dialog|save` resolves to for the current `exportDoc`
 * call. `null` = the user cancelled (exporters then write nothing).
 * `undefined` = no export is armed (a stray save call is a bug).
 */
let armedSavePath: string | null | undefined;

/** Pins the Typst compile clock for byte-stable PDFs (zoom-leak gate). */
let armedPinClock: number | null = null;

async function postJson(route: string, body: unknown): Promise<unknown> {
  const res = await fetch(route, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`docs-export harness: ${route} failed: HTTP ${res.status}`);
  }
  return res.json();
}

async function postSave(path: string, bytes: Uint8Array): Promise<void> {
  const res = await fetch(`/__save?path=${encodeURIComponent(path)}`, {
    method: "POST",
    body: bytes,
  });
  if (!res.ok) {
    throw new Error(
      `docs-export harness: cannot save ${path}: HTTP ${res.status}`,
    );
  }
}

const tauriShim: TauriInternals = {
  async invoke(cmd, args) {
    switch (cmd) {
      case "read_file_as_base64": {
        const path = String(args?.path ?? "");
        const res = await fetch(
          `/__localfile?path=${encodeURIComponent(path)}`,
        );
        if (!res.ok) throw new Error(`cannot read ${path}: HTTP ${res.status}`);
        return res.text();
      }
      case "plugin:dialog|save":
        if (armedSavePath === undefined) {
          throw new Error(
            "docs-export harness: save dialog called without an armed export",
          );
        }
        return armedSavePath;
      case "write_file":
        await postSave(
          String(args?.path ?? ""),
          new TextEncoder().encode(String(args?.content ?? "")),
        );
        return null;
      case "write_file_binary":
        await postSave(
          String(args?.path ?? ""),
          // Bytes cross IPC as base64 (write_file_binary's payload contract).
          Uint8Array.from(atob(String(args?.content ?? "")), (c) =>
            c.charCodeAt(0),
          ),
        );
        return null;
      case "compile_typst_pdf": {
        const result = (await postJson("/__compile", {
          main: args?.main,
          files: args?.files,
          savePath: args?.savePath,
          pinClock: armedPinClock,
        })) as { warnings: string[] };
        return result.warnings;
      }
      case "rasterize_svg": {
        const result = (await postJson("/__rasterize", {
          svg: args?.svg,
          width: args?.width,
          height: args?.height,
          scale: args?.scale,
        })) as { pngBase64: string };
        return result.pngBase64;
      }
      default:
        throw new Error(`docs-export harness: unimplemented invoke('${cmd}')`);
    }
  },
  convertFileSrc(filePath, protocol = "asset") {
    // The same shapes Tauri's convertFileSrc produces per platform; the
    // export pipeline's image-src.ts accepts all four prefixes
    // (`localimg://localhost/<enc>`, `http://<scheme>.localhost/<enc>`).
    // The harness emits the *host* platform's shape so a Windows run
    // exercises the Windows URL path end to end.
    const encoded = encodeURIComponent(filePath);
    const isWindows =
      typeof navigator !== "undefined" && /windows/i.test(navigator.userAgent);
    return isWindows
      ? `http://${protocol}.localhost/${encoded}`
      : `${protocol}://localhost/${encoded}`;
  },
};

(
  window as unknown as { __TAURI_INTERNALS__: TauriInternals }
).__TAURI_INTERNALS__ = tauriShim;

// ---------------------------------------------------------------------------
// Styles: the same sheets the live viewer document carries at export time.
// ---------------------------------------------------------------------------

import "../../src/app.css";
import "$lib/styles/markdown.css";

// ---------------------------------------------------------------------------
// Render + export pipeline (the app's own code).
// ---------------------------------------------------------------------------

import {
  renderMarkdown,
  injectThemeCss,
  syncViewerBackground,
} from "$lib/utils/markdown";
import { buildStandaloneHtml } from "$lib/export/document";
import { generateFrontmatterCardHtml } from "$lib/export/frontmatter-card";
import { ensureExporters, runExporter } from "$lib/export/registry.svelte";
import type { ExportResult } from "$lib/export/types";
import { fileState } from "$lib/stores/file.svelte";
import { setHarnessThemeType } from "$lib/stores/viewer.svelte";
import { withNominalZoom, setHarnessZoom } from "$lib/stores/zoom.svelte";

export interface RenderDocPayload {
  /** Raw markdown source of the document. */
  markdown: string;
  /** Absolute path of the .md file (for relative link/image resolution). */
  filePath: string;
  /** File name used for the export title. */
  fileName: string;
  /** Theme id (injected as the active theme, like a selected app theme). */
  themeId: string;
  /** Full CSS text of the theme. */
  themeCss: string;
  /** Theme kind: emitted as data-theme and used for native controls. */
  themeType: "light" | "dark";
}

export interface RenderDocResult {
  html: string;
  warnings: string[];
}

/** Payload for {@link exportDoc}: render input plus one exporter run. */
export interface ExportDocPayload extends RenderDocPayload {
  /** Exporter id as registered by `ensureExporters()` (`html`, `odt`, …). */
  exporterId: string;
  /** Per-export options exactly as the confirm dialog would resolve them. */
  options?: Record<string, unknown>;
  /**
   * Path the save dialog resolves to. `null` simulates the user cancelling
   * — the exporter then returns without writing anything.
   */
  savePath?: string | null;
  /**
   * Pins the Typst compile clock (`datetime.today()`, PDF timestamps) so
   * repeated compiles are byte-identical — the zoom-leak gate byte-compares
   * PDFs. `null`/omitted = real generation time, like the app.
   */
  pinClock?: number | null;
  /**
   * Harness "on-screen" zoom to render at (like the app zoomed to this
   * level before exporting). Exports must not see it — the zoom-leak gate
   * runs the same entry at 1 and 2 and byte-compares the artifacts
   * (TEST-PLAN 7.2). Restored to 1 when the export finishes.
   */
  screenZoom?: number | null;
}

/** Load every @font-face before rendering — see `renderDoc` below. */
async function loadFonts(): Promise<void> {
  // Text measurement bakes font metrics into diagram geometry and
  // rasterized label math — load every @font-face before rendering so
  // measurements never race the webfont download (CSS fonts only start
  // loading once used, so `document.fonts.ready` alone is not enough).
  await Promise.all(
    Array.from(document.fonts).map((face) => face.load().catch(() => {})),
  );
  await document.fonts.ready;
}

/** Apply the theme to the harness document like a selected app theme. */
function applyTheme(payload: RenderDocPayload): void {
  // Extension pre-renders (Vega-Lite theme=auto) read live DOM tokens from
  // #viewer-content — apply the theme before rendering.
  injectThemeCss(payload.themeId, payload.themeCss);
  document.documentElement.setAttribute("data-theme", payload.themeType);
  document.documentElement.setAttribute("data-theme-id", payload.themeId);
  syncViewerBackground();
  setHarnessThemeType(payload.themeType);
}

export async function renderDoc(
  payload: RenderDocPayload,
): Promise<RenderDocResult> {
  await loadFonts();
  applyTheme(payload);

  const { html, frontmatter } = await renderMarkdown(
    payload.markdown,
    payload.filePath,
    // Export rendering: honor <!-- export: skip --> regions exactly like the
    // app's Export as HTML (handleExport passes the same flag).
    { forExport: true },
  );

  // Same shape as exporters/html.ts: frontmatter card when there is
  // frontmatter (includeFrontmatter defaults to true).
  const frontmatterCardHtml = frontmatter
    ? generateFrontmatterCardHtml(frontmatter)
    : undefined;

  const { html: standalone, warnings } = await buildStandaloneHtml(
    html,
    frontmatter,
    payload.fileName,
    {
      invokeImpl: (cmd, args) => tauriShim.invoke(cmd, args),
      frontmatterCardHtml,
      themeType: payload.themeType,
    },
  );

  return { html: standalone, warnings };
}

/**
 * Run one real exporter over the document — the production pipeline
 * (`renderMarkdown({forExport:true})` → `runExporter`), mirroring
 * `handleExport` in `src/routes/+page.svelte`:
 *
 * - the render happens with the armed theme applied and the harness
 *   "on-screen" zoom in effect (like the app renders at its zoom), and
 * - the exporter runs inside `withNominalZoom` (measurement-based
 *   exporters must not see the on-screen zoom).
 */
export async function exportDoc(
  payload: ExportDocPayload,
): Promise<ExportResult> {
  await loadFonts();
  applyTheme(payload);
  fileState.currentFile = payload.filePath;
  armedSavePath = payload.savePath ?? null;
  armedPinClock = payload.pinClock ?? null;
  setHarnessZoom(payload.screenZoom ?? 1);

  try {
    const { html, frontmatter, tokens } = await renderMarkdown(
      payload.markdown,
      payload.filePath,
      { forExport: true },
    );
    await ensureExporters();
    return await withNominalZoom(() =>
      runExporter(payload.exporterId, {
        markdown: payload.markdown,
        html,
        frontmatter,
        fileName: payload.fileName,
        tokens,
        options: payload.options,
      }),
    );
  } finally {
    armedSavePath = undefined;
    armedPinClock = null;
    setHarnessZoom(1);
  }
}

// Exposed for page.evaluate() in scripts/build-docs.mjs,
// scripts/build-readme-assets.mjs and testing/tools/review-runner/run.mjs.
declare global {
  interface Window {
    renderDoc: typeof renderDoc;
    exportDoc: typeof exportDoc;
  }
}
window.renderDoc = renderDoc;
window.exportDoc = exportDoc;
