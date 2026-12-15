/**
 * Docs-export harness entry.
 *
 * Renders one markdown file with the app's own pipeline — `renderMarkdown`
 * (all extensions: KaTeX, mhchem, Mermaid, Vega-Lite, SMILES, layout) and
 * `buildStandaloneHtml` (the Export-as-HTML builder) — and returns the
 * standalone HTML. Driven by `scripts/build-docs.mjs` through Playwright.
 *
 * Two seams are replaced here, both mirroring the desktop app exactly:
 *
 * - `window.__TAURI_INTERNALS__` implements the two IPC calls the render
 *   pipeline and the exporter use (`read_file_as_base64` via the harness
 *   dev-server's `/__localfile` route, and `convertFileSrc` producing the
 *   same `localimg://localhost/<encoded>` shape the app uses).
 * - `$lib/stores/zoom.svelte` is aliased to `zoom-stub.ts` (exports run at
 *   nominal zoom 1.0).
 */

// ---------------------------------------------------------------------------
// Tauri shim — installed before anything calls into @tauri-apps/api.
// ---------------------------------------------------------------------------

interface TauriInternals {
  invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>;
  convertFileSrc(filePath: string, protocol?: string): string;
}

const tauriShim: TauriInternals = {
  async invoke(cmd, args) {
    if (cmd === "read_file_as_base64") {
      const path = String(args?.path ?? "");
      const res = await fetch(`/__localfile?path=${encodeURIComponent(path)}`);
      if (!res.ok) throw new Error(`cannot read ${path}: HTTP ${res.status}`);
      return res.text();
    }
    throw new Error(`docs-export harness: unimplemented invoke('${cmd}')`);
  },
  convertFileSrc(filePath, protocol = "asset") {
    // Same shape as Tauri's convertFileSrc on Unix — matches the
    // `localimg://localhost/<encoded>` prefix in export/image-src.ts.
    return `${protocol}://localhost/${encodeURIComponent(filePath)}`;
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

export async function renderDoc(
  payload: RenderDocPayload,
): Promise<RenderDocResult> {
  // Text measurement bakes font metrics into diagram geometry and
  // rasterized label math — load every @font-face before rendering so
  // measurements never race the webfont download (CSS fonts only start
  // loading once used, so `document.fonts.ready` alone is not enough).
  await Promise.all(
    Array.from(document.fonts).map((face) => face.load().catch(() => {})),
  );
  await document.fonts.ready;

  // Apply the theme before rendering: extension pre-renders (Vega-Lite
  // theme=auto) read live DOM tokens from #viewer-content.
  injectThemeCss(payload.themeId, payload.themeCss);
  document.documentElement.setAttribute("data-theme", payload.themeType);
  document.documentElement.setAttribute("data-theme-id", payload.themeId);
  syncViewerBackground();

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

// Exposed for page.evaluate() in scripts/build-docs.mjs.
declare global {
  interface Window {
    renderDoc: typeof renderDoc;
  }
}
window.renderDoc = renderDoc;
