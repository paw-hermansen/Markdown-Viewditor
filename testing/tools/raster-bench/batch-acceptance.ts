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
  clearMathRasterCache,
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

export interface CacheAcceptanceResult {
  firstMs: number;
  secondMs: number;
  speedup: number;
  /** Hit bytes identical to the fresh renders they were cached from. */
  hitBytesIdentical: boolean;
}

/**
 * Phase 5 acceptance — the cross-export cache: a second pass over the
 * corpus is all hits, and hit bytes are identical to fresh renders (the
 * fingerprint keys out any environment drift instead of serving it).
 */
export async function runCacheAcceptance(
  corpus: CorpusFormula[],
): Promise<CacheAcceptanceResult> {
  clearMathRasterCache();
  const items = corpus.map(toOptions);
  const first: Uint8Array[] = [];
  const t0 = performance.now();
  for (const item of items) {
    first.push((await renderMathToPng(item)).png);
  }
  const firstMs = performance.now() - t0;

  let hitBytesIdentical = true;
  const t1 = performance.now();
  for (let i = 0; i < items.length; i++) {
    const hit = await renderMathToPng(items[i]);
    const a = hit.png;
    const b = first[i];
    if (a.length !== b.length) {
      hitBytesIdentical = false;
    } else {
      for (let j = 0; j < a.length; j++) {
        if (a[j] !== b[j]) {
          hitBytesIdentical = false;
          break;
        }
      }
    }
  }
  const secondMs = performance.now() - t1;
  return {
    firstMs,
    secondMs,
    speedup: firstMs / Math.max(secondMs, 0.001),
    hitBytesIdentical,
  };
}

export async function runBatchAcceptance(
  corpus: CorpusFormula[],
): Promise<BatchAcceptanceResult> {
  // The Phase 5 cache would turn the single runs into hits and make the
  // timing meaningless — each section measures what it claims.
  clearMathRasterCache();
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
