/**
 * Stub for `$lib/stores/file.svelte.ts` in the docs-export harness — only
 * the surface the export pipeline reads (`fileState.currentFile` for
 * save-name suggestions and relative-image resolution, `getFileName` for
 * the title fallback). The real store is a runes module the plain Vite
 * build cannot compile; `window.exportDoc` arms `fileState.currentFile`
 * from its payload before running an exporter.
 */

export const fileState = { currentFile: null as string | null };

export function getFileName(path: string): string {
  const lastSlash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return lastSlash >= 0 ? path.substring(lastSlash + 1) : path;
}
