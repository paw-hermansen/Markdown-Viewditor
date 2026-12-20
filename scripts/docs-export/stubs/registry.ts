/**
 * Stub for `$lib/export/registry.svelte.ts` in the docs-export harness.
 *
 * The real registry holds its exporter list in `$state` (runes), which a
 * plain Vite build cannot compile — the same seam-replacement pattern as
 * `zoom-stub.ts`. The API and `ensureExporters()`'s registration order
 * mirror the real registry exactly; only the `$state` wrapper is dropped.
 * If the real registry's API changes, `scripts/docs-export/main.ts`'s
 * `exportDoc` fails loudly here — keep the mirror in step.
 */
import type { Exporter, ExportContext, ExportResult } from "$lib/export/types";

const exporters: Exporter[] = [];

export function registerExporter(exporter: Exporter): void {
  if (!exporters.some((e) => e.id === exporter.id)) {
    exporters.push(exporter);
  }
}

export function unregisterExporter(id: string): void {
  const i = exporters.findIndex((e) => e.id === id);
  if (i >= 0) exporters.splice(i, 1);
}

export function listExporters(): Exporter[] {
  return exporters;
}

export function getExporter(id: string): Exporter | undefined {
  return exporters.find((e) => e.id === id);
}

export async function runExporter(
  id: string,
  ctx: ExportContext,
): Promise<ExportResult> {
  const exporter = exporters.find((e) => e.id === id);
  if (!exporter) {
    throw new Error(`Unknown exporter: ${id}`);
  }
  return exporter.export(ctx);
}

let builtinsLoad: Promise<void> | null = null;
export function ensureExporters(): Promise<void> {
  if (!builtinsLoad) {
    builtinsLoad = (async () => {
      const { htmlExporter } = await import("$lib/export/exporters/html");
      registerExporter(htmlExporter);
      const { htmlBundleExporter } =
        await import("$lib/export/exporters/html-bundle");
      registerExporter(htmlBundleExporter);
      const { typstPdfExporter } =
        await import("$lib/export/exporters/typst-pdf");
      registerExporter(typstPdfExporter);
      const { odtExporter } = await import("$lib/export/exporters/odt");
      registerExporter(odtExporter);
      const { docxExporter } = await import("$lib/export/exporters/docx");
      registerExporter(docxExporter);
    })().catch((e) => {
      builtinsLoad = null;
      throw e;
    });
  }
  return builtinsLoad;
}
