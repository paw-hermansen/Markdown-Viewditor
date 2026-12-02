/**
 * Phase 2 acceptance — batch vs single pixel equality for the production
 * batch API (`renderMathToPngBatch` / `warmMathRasterCache`), on real
 * engines. The unit tests pin the API shape in jsdom; this pins that the
 * batched pipeline produces bit-identical PNGs to the per-formula path,
 * with the Typst export option profile (the warm pass's actual workload).
 *
 * Batch-vs-single is stricter than spike #2's C↔B read: it exercises the
 * production geometry code (shared helpers), the single-settle batching,
 * and the full crop/encode tail.
 */
import {
  renderMathToPng,
  renderMathToPngBatch,
  type MathPngOptions,
} from "$lib/export/math-render";
import type { CorpusFormula } from "./corpus";
import { diffRgba, pngToRgba, type PixelDiff } from "./spike-batch";

export interface BatchAcceptanceResult {
  profile: Record<string, unknown>;
  /** Sequential single-path wall time for the corpus (ms). */
  singlesMs: number;
  /** One batched capture for the whole corpus (ms). */
  batchMs: number;
  formulas: { name: string; diff: PixelDiff }[];
  verdict: {
    identical: boolean;
    differingPixels: number;
    maxChannelDelta: number;
    dimsMismatched: number;
  };
}

/** The Typst math export profile — the warm pass's real workload. */
function toOptions(f: CorpusFormula): MathPngOptions {
  return {
    tex: f.tex,
    displayMode: f.displayMode,
    resolution: 2,
    targetFontSize: 13,
    trimToInk: false,
    matchDomInk: true,
    color: "#000000",
    ...(f.displayMode ? { layoutWidthPx: 718 } : {}),
  };
}

export async function runBatchAcceptance(
  corpus: CorpusFormula[],
): Promise<BatchAcceptanceResult> {
  const items = corpus.map(toOptions);

  // Singles first — the "before" side (and what the cache would serve).
  const singles: Uint8Array[] = [];
  const singlesStart = performance.now();
  for (let i = 0; i < items.length; i++) {
    const rendered = await renderMathToPng(items[i]);
    singles.push(rendered.png);
    if (typeof window !== "undefined") {
      (window as unknown as { __RASTER_STATUS__?: string }).__RASTER_STATUS__ =
        `batch-acceptance singles ${i + 1}/${items.length}`;
    }
  }
  const singlesMs = performance.now() - singlesStart;

  const batchStart = performance.now();
  const batch = await renderMathToPngBatch(items);
  const batchMs = performance.now() - batchStart;

  const formulas: { name: string; diff: PixelDiff }[] = [];
  for (let i = 0; i < items.length; i++) {
    const a = await pngToRgba(singles[i]);
    const b = await pngToRgba(batch[i].png);
    formulas.push({ name: corpus[i].name, diff: diffRgba(a, b) });
  }

  const differingPixels = formulas.reduce(
    (s, r) => s + r.diff.differingPixels,
    0,
  );
  const maxChannelDelta = formulas.reduce(
    (s, r) => Math.max(s, r.diff.maxChannelDelta),
    0,
  );
  const dimsMismatched = formulas.filter((r) => !r.diff.dimsEqual).length;
  return {
    profile: {
      resolution: 2,
      targetFontSize: 13,
      trimToInk: false,
      matchDomInk: true,
      color: "#000000",
      layoutWidthPx: 718,
    },
    singlesMs,
    batchMs,
    formulas,
    verdict: {
      identical: differingPixels === 0 && dimsMismatched === 0,
      differingPixels,
      maxChannelDelta,
      dimsMismatched,
    },
  };
}
