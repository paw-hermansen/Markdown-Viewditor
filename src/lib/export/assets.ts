/**
 * Asset inlining for self-contained HTML export. Rewrites `url(...)` in CSS
 * (woff2 fonts only — woff/ttf were stripped from katex.woff2.css) and
 * `localimg://` / `asset://` image srcs in HTML to `data:` URIs so the
 * exported file has no external dependencies.
 *
 * Per-asset failures are non-fatal: a warning is recorded and the original
 * URL is left in place, so a single broken image doesn't abort the export.
 */

import { bytesToDataUri } from "$lib/utils/base64";
import { base64ToBytes } from "$lib/utils/base64";
import { extractLocalImgPath, mimeFromHref } from "./image-src";

export interface InlineResult<T> {
  value: T;
  warnings: string[];
}

/** Match `url(...)` references in CSS, capturing the inside. */
const CSS_URL_RE = /url\((['"]?)([^'")]+)\1\)/g;

/**
 * Inline every `url(...)` in `cssText` to a `data:` URI by fetching the
 * referenced same-origin resource. Cross-origin URLs (http(s)) are left
 * untouched — inlining them would require CORS and inflate the file.
 *
 * Only same-origin paths (Vite-emitted assets, relative fonts) are inlined.
 */
/** One fetched asset on its way to its destination. */
export interface FetchedAsset {
  href: string;
  data: Uint8Array;
  mime: string;
}

/**
 * Where one fetched asset lands — a `data:` URI (standalone HTML) or a named
 * zip entry path (HTML bundle). Returns the URL the rewritten text uses.
 */
export type AssetDestination = (
  asset: FetchedAsset,
) => Promise<string> | string;

/** Rewrite every CSS `url(...)` asset through `destination`. */
export async function rewriteCssAssets(
  cssText: string,
  fetchImpl: typeof fetch,
  destination: AssetDestination,
  verb = "embedded",
): Promise<InlineResult<string>> {
  const warnings: string[] = [];
  const matches = [...cssText.matchAll(CSS_URL_RE)];
  if (matches.length === 0) return { value: cssText, warnings };

  // Deduplicate: the same font URL may appear in multiple @font-face rules.
  const uniqueHrefs = [...new Set(matches.map((m) => m[2]))];
  const rewriteMap = new Map<string, string>();

  await Promise.all(
    uniqueHrefs.map(async (href) => {
      // Skip absolute URLs (http://, https://, data:, blob:).
      if (/^(https?:|data:|blob:)/i.test(href)) return;
      try {
        const res = await fetchImpl(href);
        if (!res.ok) {
          warnings.push(`CSS asset ${href} returned ${res.status}`);
          return;
        }
        const data = new Uint8Array(await res.arrayBuffer());
        const mime = res.headers.get("content-type") ?? mimeFromHref(href);
        rewriteMap.set(href, await destination({ href, data, mime }));
      } catch (err) {
        warnings.push(
          `CSS asset ${href} could not be ${verb}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }),
  );

  let out = cssText;
  for (const [href, target] of rewriteMap) {
    out = out.split(href).join(target);
  }
  return { value: out, warnings };
}

/** Rewrite every local image src through `destination`. */
export async function rewriteHtmlImages(
  html: string,
  fetchImpl: typeof fetch,
  invokeImpl: InvokeImpl | undefined,
  destination: AssetDestination,
  verb = "embedded",
): Promise<InlineResult<string>> {
  const warnings: string[] = [];
  const matches = [...html.matchAll(IMG_SRC_RE)];
  if (matches.length === 0) return { value: html, warnings };

  const uniqueSrcs = [...new Set(matches.map((m) => m[3]))];
  const rewriteMap = new Map<string, string>();

  await Promise.all(
    uniqueSrcs.map(async (src) => {
      // Only embed Tauri-served local protocols; leave web URLs alone.
      // Matches: localimg://, asset://, http://localimg.localhost/,
      // http://asset.localhost/, http(s)://localhost/
      if (
        !/^((localimg|asset):|https?:\/\/(localhost|localimg\.localhost|asset\.localhost)\/)/i.test(
          src,
        )
      )
        return;

      const localPath = extractLocalImgPath(src);
      const displayPath = localPath ?? src;
      try {
        let data: Uint8Array;
        let mime: string;
        if (localPath && invokeImpl) {
          // localimg:// URLs: read the file via Tauri IPC. The Fetch API
          // does not support custom URI schemes, so fetch() would fail.
          const base64 = (await invokeImpl("read_file_as_base64", {
            path: localPath,
          })) as string;
          data = base64ToBytes(base64);
          mime = mimeFromHref(localPath);
        } else {
          // http://localhost or asset:// — use fetch (works for http scheme).
          const res = await fetchImpl(src);
          if (!res.ok) {
            warnings.push(`Image ${displayPath} returned ${res.status}`);
            return;
          }
          data = new Uint8Array(await res.arrayBuffer());
          mime = res.headers.get("content-type") ?? mimeFromHref(src);
        }
        rewriteMap.set(src, await destination({ href: src, data, mime }));
      } catch (err) {
        warnings.push(
          `Image ${displayPath} could not be ${verb}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }),
  );

  let out = html;
  for (const [src, target] of rewriteMap) {
    // Split/join on the raw src is safe: these are protocol-prefixed URLs
    // that cannot accidentally match other substrings.
    out = out.split(src).join(target);
  }
  return { value: out, warnings };
}

/**
 * Remove `@font-face` blocks whose `font-family` starts with `KaTeX_` from
 * the CSS text — the ~300 KB KaTeX font bundle is dead weight in documents
 * without math.
 */
export function stripKatexFontFaces(cssText: string): string {
  return cssText.replace(
    /@font-face\s*\{[^}]*font-family:\s*KaTeX_[^}]*\}/g,
    "",
  );
}

/** Does the exported HTML render any KaTeX (so its fonts are load-bearing)? */
export function htmlHasMath(html: string): boolean {
  return /class="[^"]*\bkatex\b/.test(html);
}

export async function inlineCssAssets(
  cssText: string,
  fetchImpl: typeof fetch = fetch,
): Promise<InlineResult<string>> {
  return rewriteCssAssets(
    cssText,
    fetchImpl,
    ({ data, mime }) => bytesToDataUri(data, mime),
    "inlined",
  );
}

/** Match `src="..."` and `src='...'` in <img> tags. */
// Matches markdown `<img src>` and SVG `<image href>`/`<image xlink:href>`
// (vega image marks), same (prefix, quote, src) group structure.
const IMG_SRC_RE =
  /(<img\s[^>]*?src=|<image\s[^>]*?(?:xlink:)?href=)(['"])([^'"]+)\2/gi;

/** Tauri `invoke` call signature. */
export type InvokeImpl = (
  cmd: string,
  args?: Record<string, unknown>,
) => Promise<unknown>;

/**
 * Inline `localimg://` / `asset://` / `http://localhost` image srcs by
 * rewriting them to `data:` URIs so the exported file has no external
 * dependencies.
 *
 * `localimg://` URLs are loaded via Tauri IPC (`read_file_as_base64`)
 * because the browser Fetch API does not support custom URI schemes.
 * Other local URLs (`http://localhost`) still go through `fetchImpl`.
 */
export async function inlineImages(
  html: string,
  fetchImpl: typeof fetch = fetch,
  invokeImpl?: InvokeImpl,
): Promise<InlineResult<string>> {
  return rewriteHtmlImages(
    html,
    fetchImpl,
    invokeImpl,
    ({ data, mime }) => bytesToDataUri(data, mime),
    "inlined",
  );
}
