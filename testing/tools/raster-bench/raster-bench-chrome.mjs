#!/usr/bin/env node
/**
 * Raster-bench driver: run testing/tools/raster-bench in headless Chrome
 * via CDP (no dependencies; needs Node >= 22 for global WebSocket).
 *
 * Fallback for machines without the WebKitGTK python stack. The engine
 * differs from the app's Linux webview (Blink vs WebKit) — spike #2 pixel
 * results are engine-specific, so prefer raster-bench.py where possible.
 *
 * Usage (with `npm run dev` running):
 *   node testing/tools/raster-bench/raster-bench-chrome.mjs [--url URL] [--out FILE]
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const URL_ = arg("url", "http://localhost:5173/");
const OUT = arg("out", "/tmp/opencode/raster-bench-chrome.json");
const TIMEOUT_MS = Number(arg("timeout", "600")) * 1000;
const PORT = 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${PORT}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  process.on("exit", () => chrome.kill());

  // Wait for the DevTools endpoint.
  let listUrl = null;
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      listUrl = targets.find((t) => t.type === "page")?.webSocketDebuggerUrl;
      if (listUrl) break;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  if (!listUrl) throw new Error("Chrome DevTools endpoint did not come up");

  const ws = new WebSocket(listUrl);
  await new Promise((r) => (ws.onopen = r));
  let nextId = 1;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const res = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result?.result?.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url: URL_ });

  const started = Date.now();
  let json = null;
  while (Date.now() - started < TIMEOUT_MS) {
    // Kick the harness module inside the loaded app page (idempotent).
    // Only once the real page is loaded — an import on about:blank fails
    // with "no base URL".
    if ((await evaluate("location.href.startsWith('http')")) === true) {
      await evaluate(
        "window.__RASTER_BENCH_STARTED__ ? 'started' : " +
          "import('/testing/tools/raster-bench/bench.ts').then(() => 'started', " +
          "(e) => { window.__RASTER_BENCH__ = { error: 'import failed: ' + String(e) }; " +
          "window.__RASTER_BENCH_DONE__ = true; })",
      );
    }
    const status = await evaluate(
      "document.getElementById('raster-bench-status')?.textContent ?? ''",
    );
    console.error(`[${((Date.now() - started) / 1000).toFixed(1)}s] status: ${status}`);
    const done = await evaluate("window.__RASTER_BENCH_DONE__ === true");
    if (done === true) {
      json = await evaluate("JSON.stringify(window.__RASTER_BENCH__)");
      break;
    }
    await sleep(500);
  }
  ws.close();
  chrome.kill();

  if (!json) {
    console.error("ERROR: timeout or no result");
    process.exit(1);
  }
  const result = JSON.parse(json);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(result, null, 2));
  printSummary(result, OUT);
}

function printSummary(result, outPath) {
  if (result.error) {
    console.log(`harness error: ${result.error}`);
    return;
  }
  const { phase0, spike, svgRaster, meta } = result;
  console.log(`engine: ${meta.userAgent}`);
  console.log(`full result: ${outPath}\n`);
  console.log("Phase 0 — stage means (ms) per formula:");
  for (const dom of ["small", "padded"]) {
    const agg = phase0.aggregate[dom];
    console.log(
      `  DOM=${dom}  corpus wall time ${phase0.wallTimeProxyMs[dom].toFixed(0)} ms`,
    );
    for (const [key, s] of Object.entries(agg)) {
      console.log(
        `    ${key.padEnd(18)} mean ${s.meanMs.toFixed(2).padStart(8)}  sum ${s.sumMs.toFixed(1).padStart(9)}`,
      );
    }
  }
  console.log(
    `\nSVG raster (${svgRaster.engine}): mean per call ${svgRaster.meanPerCallMs.toFixed(2)} ms`,
  );
  for (const run of svgRaster.runs) {
    console.log(
      `  ${run.name.padEnd(12)} mean ${run.meanMs.toFixed(2)} ms  cached ${run.cachedMs.toFixed(2)} ms  (${run.bytes} B)`,
    );
  }
  const v = spike.verdict;
  console.log("\nSpike #2:");
  console.log(`  batchTranslationIdentical (C↔B): ${v.batchTranslationIdentical}`);
  console.log(`  spikeFidelityIdentical   (A↔C): ${v.spikeFidelityIdentical}`);
  console.log(
    `  C↔B differing pixels: ${v.cbDifferingPixels}  max channel delta: ${v.cbMaxChannelDelta}`,
  );
  const probe = spike.fractionalProbe;
  console.log(
    `  fractional probe (0 vs 0.5 px): differing pixels ${probe.differingPixels}  max channel delta ${probe.maxChannelDelta}`,
  );
  const ba = result.batchAcceptance;
  const bv = ba.verdict;
  console.log("\nPhase 2 acceptance (batch vs single, Typst profile):");
  console.log(`  identical: ${bv.identical}`);
  console.log(
    `  differing pixels: ${bv.differingPixels}  max channel delta: ${bv.maxChannelDelta}  dims mismatched: ${bv.dimsMismatched}`,
  );
  console.log(
    `  corpus: ${ba.singlesMs.toFixed(0)} ms sequential singles -> ${ba.batchMs.toFixed(0)} ms one batch`,
  );
  const ca = result.cacheAcceptance;
  console.log("\nPhase 5 acceptance (cross-export cache, 20-formula corpus):");
  console.log(
    `  first pass ${ca.firstMs.toFixed(0)} ms -> second pass ${ca.secondMs.toFixed(0)} ms (${ca.speedup.toFixed(1)}x)  hit bytes identical: ${ca.hitBytesIdentical}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
