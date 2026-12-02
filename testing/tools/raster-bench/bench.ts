/**
 * Raster-bench harness — Phase 0 measurement + spike #2 for the
 * raster-path-optimization plan (see .opencode/plans/raster-path-optimization.md).
 *
 * Runs in a real browser/webview (jsdom cannot rasterize glyphs or lay out
 * KaTeX). With `npm run dev` running, load the app page
 * (`http://localhost:5173/`) and start the harness with a dynamic import:
 *
 *   import('/testing/tools/raster-bench/bench.ts')
 *
 * (The drivers `raster-bench.py` / `raster-bench-chrome.mjs` do exactly
 * that.) Running inside the app document is deliberate: it is the document
 * the export pipeline clones, so the DOM costs measured here match
 * production more closely than a bare page would.
 *
 * Results land in `window.__RASTER_BENCH__` (JSON) once
 * `window.__RASTER_BENCH_DONE__` is true.
 */
import "$lib/styles/katex/katex.woff2.css";
import { injectKaTeXStyles } from "$lib/extensions/katex/styles";
import {
  clearMathRasterCache,
  ensureMathFontsLoaded,
  renderMathToPng,
  setMathRasterTimingSink,
  type MathRasterTimings,
} from "$lib/export/math-render";
import { rasterizeSvg, clearSvgRasterCache } from "$lib/export/svg-rasterize";
import { CORPUS } from "./corpus";
import { runSpike, type SpikeResult } from "./spike-batch";
import {
  runBatchAcceptance,
  runCacheAcceptance,
  type BatchAcceptanceResult,
  type CacheAcceptanceResult,
} from "./batch-acceptance";

/* ──────────────────── result types ───────────────────────────────────── */

interface StageStats {
  meanMs: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  sumMs: number;
}

interface Phase0Run {
  dom: "small" | "padded";
  name: string;
  timings: MathRasterTimings;
}

interface Phase0Result {
  profile: Record<string, unknown>;
  runs: Phase0Run[];
  aggregate: Record<"small" | "padded", Record<string, StageStats>>;
  wallTimeProxyMs: Record<"small" | "padded", number>;
  warmUp: MathRasterTimings | null;
}

interface SvgRasterRun {
  name: string;
  width: number;
  height: number;
  runsMs: number[];
  /** Phase 6 cache hit cost (same SVG right after a cold render). */
  cachedMs: number;
  meanMs: number;
  bytes: number;
}

interface SvgRasterResult {
  engine: string;
  runs: SvgRasterRun[];
  meanPerCallMs: number;
}

interface BenchResult {
  meta: {
    userAgent: string;
    devicePixelRatio: number;
    when: string;
  };
  phase0: Phase0Result;
  svgRaster: SvgRasterResult;
  spike: SpikeResult;
  batchAcceptance: BatchAcceptanceResult;
  cacheAcceptance: CacheAcceptanceResult;
}

const STAGE_KEYS: (keyof MathRasterTimings)[] = [
  "katexRenderMs",
  "html2canvasLoadMs",
  "fontWaitMs",
  "rafSettleMs",
  "measureMs",
  "html2canvasMs",
  "scansMs",
  "encodeMs",
  "otherMs",
  "totalMs",
];

function stats(values: number[]): StageStats {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((s, v) => s + v, 0);
  return {
    meanMs: sum / values.length,
    medianMs: sorted[Math.floor(sorted.length / 2)],
    p95Ms: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)],
    maxMs: sorted[sorted.length - 1],
    sumMs: sum,
  };
}

function ensureUi(): { status: HTMLElement; result: HTMLElement } {
  let status = document.getElementById("raster-bench-status");
  let result = document.getElementById("raster-bench-result");
  if (!status || !result) {
    const box = document.createElement("div");
    box.id = "raster-bench-ui";
    box.style.cssText =
      "position:fixed;right:8px;bottom:8px;z-index:99999;max-width:40vw;" +
      "background:#fff;color:#000;border:1px solid #888;padding:6px;" +
      "font:12px system-ui,sans-serif;";
    status = document.createElement("div");
    status.id = "raster-bench-status";
    status.style.fontWeight = "600";
    result = document.createElement("pre");
    result.id = "raster-bench-result";
    result.style.cssText =
      "max-height:30vh;overflow:auto;font:9px ui-monospace,monospace;" +
      "white-space:pre-wrap;margin:4px 0 0;";
    box.appendChild(status);
    box.appendChild(result);
    document.body.appendChild(box);
  }
  return { status, result };
}



function setStatus(msg: string): void {
  ensureUi().status.textContent = msg;
}

/* ──────────────────── Phase 0: stage timings ─────────────────────────── */

function makeClutter(count: number): HTMLElement {
  const pad = document.createElement("div");
  pad.id = "raster-bench-pad";
  for (let i = 0; i < count; i++) {
    const d = document.createElement("div");
    d.textContent = `Padded document row ${i} — some prose text to give the clone real content to walk.`;
    d.style.cssText = "padding:2px 4px;border-bottom:1px solid #ccc;";
    pad.appendChild(d);
  }
  // A few diagram-sized inline SVGs (what Mermaid output costs the clone).
  for (let i = 0; i < 6; i++) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "600");
    svg.setAttribute("height", "400");
    svg.setAttribute("viewBox", "0 0 600 400");
    let inner = "";
    for (let n = 0; n < 40; n++) {
      const x = (n % 10) * 58 + 10;
      const y = Math.floor(n / 10) * 95 + 10;
      inner += `<rect x="${x}" y="${y}" width="48" height="30" fill="#eee" stroke="#888"/>`;
      inner += `<text x="${x + 24}" y="${y + 19}" text-anchor="middle" font-size="10">node${n}</text>`;
      if (n % 10 !== 0) {
        inner += `<path d="M${x - 10} ${y + 15} L${x} ${y + 15}" stroke="#555" fill="none"/>`;
      }
    }
    svg.innerHTML = inner;
    pad.appendChild(svg);
  }
  document.body.appendChild(pad);
  return pad;
}

async function runPhase0(): Promise<Phase0Result> {
  const runs: Phase0Run[] = [];
  let currentDom: "small" | "padded" = "small";
  let currentName = "";
  setMathRasterTimingSink((t) => {
    runs.push({ dom: currentDom, name: currentName, timings: t });
  });

  // Warm-up render: absorbs the html2canvas chunk import and first font
  // load so the measured loop shows steady-state costs (the warm record is
  // reported separately).
  currentName = "warm-up";
  const warmBefore = runs.length;
  await renderMathToPng({
    tex: "x^2",
    displayMode: false,
    resolution: 2,
    targetFontSize: 13,
    matchDomInk: true,
    layoutWidthPx: 718,
  });
  const warmUp = runs[warmBefore]?.timings ?? null;

  const profile = {
    resolution: 2,
    targetFontSize: 13,
    matchDomInk: true,
    layoutWidthPx: 718,
  } as const;

  for (const dom of ["small", "padded"] as const) {
    currentDom = dom;
    // Every section measures fresh captures — the Phase 5 cache would
    // otherwise turn repeat runs into hits.
    clearMathRasterCache();
    const pad = dom === "padded" ? makeClutter(300) : null;
    for (let i = 0; i < CORPUS.length; i++) {
      const f = CORPUS[i];
      currentName = f.name;
      setStatus(`phase0 [${dom}] ${i + 1}/${CORPUS.length} — ${f.name}`);
      await renderMathToPng({
        tex: f.tex,
        displayMode: f.displayMode,
        resolution: profile.resolution,
        targetFontSize: profile.targetFontSize,
        matchDomInk: profile.matchDomInk,
        layoutWidthPx: profile.layoutWidthPx,
      });
    }
    pad?.remove();
  }
  setMathRasterTimingSink(null);

  const aggregate = {} as Phase0Result["aggregate"];
  const wallTimeProxyMs = {} as Phase0Result["wallTimeProxyMs"];
  for (const dom of ["small", "padded"] as const) {
    const domRuns = runs.filter((r) => r.dom === dom);
    const perStage: Record<string, StageStats> = {};
    for (const key of STAGE_KEYS) {
      perStage[key] = stats(domRuns.map((r) => r.timings[key] as number));
    }
    aggregate[dom] = perStage;
    wallTimeProxyMs[dom] = domRuns.reduce((s, r) => s + r.timings.totalMs, 0);
  }

  return { profile: { ...profile }, runs, aggregate, wallTimeProxyMs, warmUp };
}

/* ──────────────────── SVG rasterization per-call cost ────────────────── */

function representativeSvgs(): { name: string; w: number; h: number; svg: string }[] {
  let shapes = "";
  for (let i = 0; i < 40; i++) {
    shapes += `<rect x="${(i % 8) * 48 + 8}" y="${Math.floor(i / 8) * 52 + 8}" width="40" height="40" fill="#dfe" stroke="#383"/>`;
    shapes += `<circle cx="${(i % 8) * 48 + 28}" cy="${Math.floor(i / 8) * 52 + 28}" r="${8 + (i % 5)}" fill="none" stroke="#336"/>`;
  }
  let text = "";
  for (let i = 0; i < 30; i++) {
    text += `<text x="12" y="${16 + i * 13}" font-family="sans-serif" font-size="11">Label ${i}: some diagram text</text>`;
  }
  let path = "";
  for (let i = 0; i < 60; i++) {
    path += `M${10 + i * 13} 10 C${20 + i * 13} 120, ${40 + i * 13} 260, ${60 + i * 13} 380 `;
  }
  return [
    {
      name: "shapes-40",
      w: 400,
      h: 280,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 280">${shapes}</svg>`,
    },
    {
      name: "text-30",
      w: 300,
      h: 400,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400">${text}</svg>`,
    },
    {
      name: "paths-60",
      w: 800,
      h: 400,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400"><path d="${path}" fill="none" stroke="#246" stroke-width="1.5"/></svg>`,
    },
  ];
}

async function runSvgRaster(): Promise<SvgRasterResult> {
  const engine =
    typeof (window as unknown as { __TAURI__?: unknown }).__TAURI__ !==
    "undefined"
      ? "resvg-invoke (Tauri/Linux)"
      : "webview-fallback (Image+canvas)";
  const runs: SvgRasterRun[] = [];
  const samples = representativeSvgs();
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    let cachedMs = 0;
    setStatus(`svg-raster ${i + 1}/${samples.length} — ${s.name}`);
    await rasterizeSvg(s.svg, s.w, s.h, 2).catch(() => undefined); // warm-up
    const runsMs: number[] = [];
    let bytes = 0;
    // Cold runs (the Phase 6 cache would turn repeats into hits).
    for (let r = 0; r < 5; r++) {
      clearSvgRasterCache();
      const t0 = performance.now();
      try {
        const png = await rasterizeSvg(s.svg, s.w, s.h, 2);
        bytes = png.length;
      } catch {
        runsMs.push(NaN);
        continue;
      }
      runsMs.push(performance.now() - t0);
    }
    // One cached repeat — the Phase 6 hit cost.
    clearSvgRasterCache();
    await rasterizeSvg(s.svg, s.w, s.h, 2).catch(() => undefined);
    const hitStart = performance.now();
    await rasterizeSvg(s.svg, s.w, s.h, 2).catch(() => undefined);
    cachedMs = performance.now() - hitStart;
    const ok = runsMs.filter((v) => Number.isFinite(v));
    runs.push({
      name: s.name,
      width: s.w,
      height: s.h,
      runsMs,
      cachedMs,
      meanMs: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : NaN,
      bytes,
    });
  }
  const all = runs.flatMap((r) => r.runsMs).filter((v) => Number.isFinite(v));
  return {
    engine,
    runs,
    meanPerCallMs: all.length
      ? all.reduce((a, b) => a + b, 0) / all.length
      : NaN,
  };
}

/* ──────────────────── main ───────────────────────────────────────────── */

async function main(): Promise<void> {
  setStatus("loading styles + fonts…");
  await injectKaTeXStyles();
  await ensureMathFontsLoaded();

  const phase0 = await runPhase0();
  const svgRaster = await runSvgRaster();

  setStatus("spike #2 — batch slicing equality…");
  const spike = await runSpike(CORPUS);

  setStatus("phase 2 acceptance — batch vs single…");
  const batchAcceptance = await runBatchAcceptance(CORPUS);

  setStatus("phase 5 acceptance — cross-export cache…");
  const cacheAcceptance = await runCacheAcceptance(CORPUS);

  const result: BenchResult = {
    meta: {
      userAgent: navigator.userAgent,
      devicePixelRatio: window.devicePixelRatio,
      when: new Date().toISOString(),
    },
    phase0,
    svgRaster,
    spike,
    batchAcceptance,
    cacheAcceptance,
  };
  (window as unknown as { __RASTER_BENCH__?: BenchResult }).__RASTER_BENCH__ =
    result;
  (window as unknown as { __RASTER_BENCH_DONE__?: boolean }).__RASTER_BENCH_DONE__ =
    true;
  setStatus(
    `done — batchTranslationIdentical: ${spike.verdict.batchTranslationIdentical}, spikeFidelityIdentical: ${spike.verdict.spikeFidelityIdentical}, batchVsSingle: ${batchAcceptance.verdict.identical}, cacheHits: ${cacheAcceptance.hitBytesIdentical}`,
  );
  const pre = ensureUi().result;
  pre.textContent = JSON.stringify(result, null, 2);
}

if (!(window as unknown as { __RASTER_BENCH_STARTED__?: boolean })
  .__RASTER_BENCH_STARTED__) {
  (window as unknown as { __RASTER_BENCH_STARTED__?: boolean })
    .__RASTER_BENCH_STARTED__ = true;
  main().catch((err: unknown) => {
  (window as unknown as { __RASTER_BENCH__?: unknown }).__RASTER_BENCH__ = {
    error: String(err),
    stack: err instanceof Error ? err.stack : undefined,
  };
  (window as unknown as { __RASTER_BENCH_DONE__?: boolean }).__RASTER_BENCH_DONE__ =
    true;
  setStatus(`error: ${String(err)}`);
  });
}
