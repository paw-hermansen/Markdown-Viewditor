/**
 * HTML Bundle exporter — produces a .zip containing an index.html with
 * images and fonts stored in separate subdirectories instead of inlined
 * as data URIs. The HTML references them with relative paths so the
 * bundle can be unpacked and served from any static host.
 *
 *   bundle.zip
 *   ├── index.html
 *   ├── images/
 *   │   ├── photo.png
 *   │   └── diagram.jpg
 *   └── fonts/
 *       ├── KaTeX_Main-Regular.woff2
 *       └── ...
 */

import JSZip from "jszip";
import { invoke } from "@tauri-apps/api/core";
import type {
  Exporter,
  ExportResult,
  ExportContext,
  OptionGroup,
  SaveFilter,
} from "../types";
import type { Frontmatter } from "$lib/types";
import { promptExportSavePath, writeExportFile } from "../save";
import { getThemeType } from "$lib/stores/viewer.svelte";
import { addImageTitles } from "../image-title";
import { htmlHasMath, rewriteCssAssets, rewriteHtmlImages } from "../assets";
import { buildHtmlShell, collectStylesheets } from "../document";
import { extractLocalImgPath } from "../image-src";
import { generateFrontmatterCardHtml, deriveTitle } from "../frontmatter-card";
import { exportPageChromeCss, resolveViewerBackground } from "../page-chrome";
import { HTML_BUNDLE_OPTION_ID as OPTION_ID } from "../option-ids";

/* ─────────────────────── option ids / helpers ─────────────────────────── */

export { OPTION_ID };

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function readIncludeFrontmatter(
  opts: Record<string, unknown> | undefined,
): boolean {
  return asBool(opts?.[OPTION_ID], true);
}

export function htmlBundleOptionGroups(ctx: ExportContext): OptionGroup[] {
  return [
    {
      id: "frontmatter",
      label: "Frontmatter",
      options: [
        {
          id: OPTION_ID,
          label: "Include frontmatter card",
          hint: "Show the frontmatter or skill card at the top of the exported document.",
          kind: "toggle",
          value: true,
          disabledWhen: () => ctx.frontmatter === null,
        },
      ],
    },
  ];
}

/** Return the basename of a URL path or href (last segment). */
function basename(href: string): string {
  const clean = href.split("?")[0].split("#")[0];
  const parts = clean.split("/");
  return parts[parts.length - 1] || "unknown";
}

/* ─────────────────────── font extraction ──────────────────────────────── */

export interface ZipEntry {
  zipPath: string;
  data: Uint8Array;
  mime: string;
}

import { stripKatexFontFaces, type InvokeImpl } from "../assets";
export { stripKatexFontFaces };

/**
 * Extract same-origin font assets from CSS `url(...)` references, returning
 * raw bytes and rewritten CSS with relative `fonts/` paths. Cross-origin
 * URLs are left untouched.
 */
export async function extractFonts(
  cssText: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ entries: ZipEntry[]; css: string; warnings: string[] }> {
  const entries: ZipEntry[] = [];
  const result = await rewriteCssAssets(
    cssText,
    fetchImpl,
    ({ href, data, mime }) => {
      const zipPath = `fonts/${basename(href)}`;
      entries.push({ zipPath, data, mime });
      return zipPath;
    },
    "extracted",
  );
  return { entries, css: result.value, warnings: result.warnings };
}

/* ─────────────────────── image extraction ─────────────────────────────── */

/**
 * Extract `localimg://` / `asset://` / `http://localhost` image srcs,
 * returning raw bytes and rewritten HTML with relative `images/` paths.
 * Non-local image URLs are left untouched.
 */
export async function extractImages(
  html: string,
  invokeImpl?: InvokeImpl,
): Promise<{ entries: ZipEntry[]; html: string; warnings: string[] }> {
  const entries: ZipEntry[] = [];
  // Track used names to handle collisions (e.g. two different paths both
  // ending in "logo.png").
  const usedNames = new Map<string, number>();
  const result = await rewriteHtmlImages(
    html,
    fetch,
    invokeImpl,
    (asset) => {
      const localPath = extractLocalImgPath(asset.href);
      const rawName = basename(localPath ?? asset.href);
      const count = usedNames.get(rawName) ?? 0;
      usedNames.set(rawName, count + 1);
      const name = count === 0 ? rawName : addSuffix(rawName, count);
      const zipPath = `images/${name}`;
      entries.push({ zipPath, data: asset.data, mime: asset.mime });
      return zipPath;
    },
    "extracted",
  );
  return { entries, html: result.value, warnings: result.warnings };
}

/**
 * Insert a numeric suffix before the file extension: "photo.png" → "photo-1.png".
 */
function addSuffix(name: string, n: number): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return `${name}-${n}`;
  return `${name.slice(0, dot)}-${n}${name.slice(dot)}`;
}

/* ─────────────────────── bundle HTML builder ──────────────────────────── */

export interface BuildBundleHtmlOptions {
  fetchImpl?: typeof fetch;
  invokeImpl?: InvokeImpl;
  cssText?: string;
  frontmatterCardHtml?: string;
  /**
   * Active theme's color-scheme type. Emitted as `data-theme="<themeType>"`
   * on the exported `<html>` so the inlined CSS's `[data-theme="light"]`
   * / `[data-theme="dark"]` selectors resolve correctly. Defaults to
   * `"light"` — the safe default for standalone shareable documents.
   */
  themeType?: "light" | "dark";
}

export interface BuildBundleHtmlResult {
  html: string;
  fontEntries: ZipEntry[];
  imageEntries: ZipEntry[];
  warnings: string[];
}

/**
 * Build an HTML document with relative paths for images and fonts.
 * Returns the HTML string plus the extracted font and image zip entries.
 */
export async function buildBundleHtml(
  htmlBody: string,
  frontmatter: Frontmatter | null,
  fileName: string,
  options: BuildBundleHtmlOptions = {},
): Promise<BuildBundleHtmlResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const warnings: string[] = [];

  // 1. Collect CSS from the live document.
  const rawCss = collectStylesheets(options.cssText ?? "");

  // 2. Strip KaTeX @font-face blocks when the document has no math,
  //    avoiding ~300 KB of unused font data in the zip.
  const hasMath = htmlHasMath(htmlBody);
  const filteredCss = hasMath ? rawCss : stripKatexFontFaces(rawCss);

  // 3. Extract font assets → zip entries + rewritten CSS.
  const fontResult = await extractFonts(filteredCss, fetchImpl);
  warnings.push(...fontResult.warnings);

  // 3. Extract image assets → zip entries + rewritten HTML.
  const imgResult = await extractImages(htmlBody, options.invokeImpl);
  warnings.push(...imgResult.warnings);

  // 4. Mirror alt text into title so exported images keep their hover
  //    tooltip (the app's tooltip is custom JS, which isn't exported).
  const titledHtml = addImageTitles(imgResult.html);

  // 5. Resolve viewer-content background for edge-to-edge bleed and build
  //    the page chrome (body padding + print reset).
  const pageChromeCss = exportPageChromeCss(resolveViewerBackground());

  const title = deriveTitle(frontmatter, fileName);
  const cardHtml = options.frontmatterCardHtml ?? "";
  const themeType = options.themeType ?? "light";

  const doc = buildHtmlShell({
    title,
    themeType,
    css: `${fontResult.css}${pageChromeCss}`,
    body: `${cardHtml}${titledHtml}`,
  });

  return {
    html: doc,
    fontEntries: fontResult.entries,
    imageEntries: imgResult.entries,
    warnings,
  };
}

/* ─────────────────────── export entry point ───────────────────────────── */

const BUNDLE_FILTER: SaveFilter = { name: "ZIP Archive", extensions: ["zip"] };

export async function exportHtmlBundle(
  markdown: string,
  html: string,
  frontmatter: Frontmatter | null,
  fileName: string,
  options?: Record<string, unknown>,
): Promise<ExportResult> {
  void markdown;
  const warnings: string[] = [];

  // Suggested name: the document name with .zip, saved next to the source.
  const savePath = await promptExportSavePath(fileName, BUNDLE_FILTER);
  if (!savePath) {
    return { warnings: [] };
  }

  const includeFrontmatter = readIncludeFrontmatter(options);
  const frontmatterCardHtml =
    includeFrontmatter && frontmatter
      ? generateFrontmatterCardHtml(frontmatter)
      : undefined;

  const bundle = await buildBundleHtml(html, frontmatter, fileName, {
    invokeImpl: invoke,
    frontmatterCardHtml,
    themeType: getThemeType(),
  });
  warnings.push(...bundle.warnings);

  const zip = new JSZip();
  zip.file("index.html", bundle.html);
  for (const entry of bundle.fontEntries) {
    zip.file(entry.zipPath, entry.data);
  }
  for (const entry of bundle.imageEntries) {
    zip.file(entry.zipPath, entry.data);
  }

  const buffer = await zip.generateAsync({ type: "arraybuffer" });
  const uint8 = new Uint8Array(buffer);

  await writeExportFile(savePath, uint8);

  return { savedPath: savePath, warnings };
}

/* ─────────────────────── exporter registration ────────────────────────── */

export const htmlBundleExporter: Exporter = {
  id: "html-bundle",
  label: "Export as HTML Bundle",
  description: "HTML with images folder",
  dialogTitle: "Export HTML Bundle",
  themeKind: "viewer",
  filter: BUNDLE_FILTER,
  optionGroups: htmlBundleOptionGroups,
  async export(ctx) {
    return exportHtmlBundle(
      ctx.markdown,
      ctx.html,
      ctx.frontmatter,
      ctx.fileName,
      ctx.options,
    );
  },
};
