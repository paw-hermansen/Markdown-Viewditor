#!/usr/bin/env node
/**
 * Review runner — the automated half of testing/TEST-PLAN.md.
 *
 * Drives the app's own render + export pipeline (the Playwright harness in
 * scripts/docs-export/) across the S7 export matrix and the S1/S2/S2b
 * walkthrough fixtures, gates each artifact mechanically, and produces a
 * human review sheet (`review.html` + rendered page images) for everything
 * that still needs an eye: aesthetics, per-viewer behavior, the native
 * print dialog.
 *
 * Usage:
 *   node testing/tools/review-runner/run.mjs                 # everything
 *   node testing/tools/review-runner/run.mjs --list          # matrix ids
 *   node testing/tools/review-runner/run.mjs --only 7.4,7.12 # id/plan filter
 *   node testing/tools/review-runner/run.mjs --checks-only   # no exports
 *   node testing/tools/review-runner/run.mjs --no-contact    # skip LibreOffice/pdftoppm
 *
 * Output: testing/tools/review-runner/out/<run-id>/ — artifacts, page
 * images, manifest.json, review.html. Exit code 1 when any gate fails.
 *
 * Requirements: `npm install`, Playwright's chromium
 * (`npx playwright install chromium`), a Rust toolchain (the PDF/raster
 * backend is `src-tauri/examples/compile-typst`, built automatically).
 * Optional: LibreOffice (`soffice`) to open ODT/DOCX contact sheets the
 * same way a human would, poppler (`pdftoppm`) for PDF page images, and
 * `python3` for the DOCX schema gate (8.13).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { spawnSync } from "node:child_process";

import {
  FIXTURES,
  EXPORTS,
  RENDERS,
  COMPARISONS,
  EXPORTER_EXT,
  THEMES,
} from "./matrix.mjs";
import { gateArtifact, compareEntries } from "./gates.mjs";
import {
  structureChecks,
  themeChecks,
  layoutChecks,
} from "./checks.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../../..");
const harnessConfig = path.join(repoRoot, "scripts/docs-export/vite.config.ts");
const defaultOut = path.join(scriptDir, "out");

/** PIN_CLOCK — pinned compile clock for byte-comparable PDFs. */
const PIN_CLOCK = 1765000000;

/* ────────────────────────────── args ─────────────────────────────────── */

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const only = opt("--only", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const outRoot = path.resolve(opt("--out", path.join(defaultOut, new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19))));

const matches = (entry) =>
  only.length === 0 ||
  only.some(
    (needle) =>
      entry.id.includes(needle) ||
      (entry.plan && entry.plan.includes(needle)),
  );

if (flag("--list")) {
  for (const e of [...EXPORTS, ...RENDERS]) {
    console.log(`${e.id}\t(${e.plan})`);
  }
  process.exit(0);
}

/* ───────────────────────────── helpers ───────────────────────────────── */

/** 1×1 stand-in for remote images (see `harnessPage`). */
const STUB_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Wall-clock timestamps embedded in package metadata (docProps/core.xml). */
const ISO_DATE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g;

/**
 * Mermaid stamps its rendered SVG ids with an incrementing per-page
 * render counter: `mmd-export-44`, `mmd-exp-45-node-8`,
 * `mmd-exp-27-mmd-export-44_flowchart-v2-pointEnd`, and the `url(#…)`
 * references to them. Two runs legitimately differ there without any
 * geometry change, so the counter is normalized before comparing text
 * parts. Internal, non-semantic.
 */
const MERMAID_ID = /mmd-(?:exp-\d+|export-\d+)/g;

/**
 * Artifact equality for the zoom-leak gate (TEST-PLAN 7.2). Byte identity
 * where possible; zip containers (ODT/DOCX/Bundle) are compared part by
 * part because their entry mtimes and `docProps/core.xml` timestamps
 * legitimately differ between two runs — those get date-normalized, every
 * binary part must match byte for byte.
 */
async function artifactsEqual(aPath, bPath) {
  const a = fs.readFileSync(aPath);
  const b = fs.readFileSync(bPath);
  if (a.equals(b)) return true;
  const ext = path.extname(aPath).toLowerCase();
  if (![".odt", ".docx", ".zip"].includes(ext)) return false;
  try {
    const { default: JSZip } = await import("jszip");
    const za = await JSZip.loadAsync(a);
    const zb = await JSZip.loadAsync(b);
    const namesA = Object.keys(za.files)
      .filter((n) => !za.files[n].dir)
      .sort();
    const namesB = Object.keys(zb.files)
      .filter((n) => !zb.files[n].dir)
      .sort();
    if (namesA.join("\n") !== namesB.join("\n")) return false;
    for (const n of namesA) {
      const [ca, cb] = await Promise.all([
        za.files[n].async("uint8array"),
        zb.files[n].async("uint8array"),
      ]);
      const ba = Buffer.from(ca);
      const bb = Buffer.from(cb);
      if (ba.equals(bb)) continue;
      if (ba.includes(0) || bb.includes(0)) return false; // binary parts: exact
      const normalize = (text) =>
        text.replace(ISO_DATE, "<date>").replace(MERMAID_ID, "<mmd-id>");
      if (normalize(ba.toString("utf8")) !== normalize(bb.toString("utf8"))) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function readFixture(key) {
  return fs.readFileSync(path.join(repoRoot, FIXTURES[key]), "utf8");
}

function themePayload(themeId) {
  const theme = THEMES[themeId];
  if (!theme) throw new Error(`unknown theme: ${themeId}`);
  return {
    themeId,
    themeType: theme.type,
    themeCss: fs.readFileSync(path.join(repoRoot, theme.cssFile), "utf8"),
  };
}

function gate(name, pass, detail) {
  return { name, pass: Boolean(pass), detail: detail ?? "" };
}

function recordGate(record, result) {
  record.gates.push(...result.gates);
  Object.assign(record.metrics, result.metrics ?? {});
}

function fmtGate(g) {
  return `${g.pass ? "ok  " : "FAIL"}  ${g.name}${g.detail ? ` — ${g.detail}` : ""}`;
}

/* ──────────────────────────── compile CLI ─────────────────────────────── */

function buildCompileCli() {
  console.log("[build] cargo build --example compile-typst");
  const res = spawnSync("cargo", ["build", "--quiet", "--example", "compile-typst"], {
    cwd: path.join(repoRoot, "src-tauri"),
    stdio: ["ignore", "ignore", "pipe"],
    encoding: "utf8",
  });
  if (res.status !== 0) {
    console.error(res.stderr || "cargo build failed");
    process.exit(1);
  }
  const exe = process.platform === "win32" ? "compile-typst.exe" : "compile-typst";
  return path.join(repoRoot, "src-tauri/target/debug/examples", exe);
}

/* ──────────────────────────── contact sheets ──────────────────────────── */

function convertToPdfPages(artifact, entryDir) {
  // ODT/DOCX → PDF via LibreOffice (what a human opens the file with),
  // then every PDF → PNG pages via pdftoppm for the review sheet.
  if (flag("--no-contact")) {
    return { pages: [], note: "contact sheets skipped (--no-contact)" };
  }
  const ext = path.extname(artifact).toLowerCase();
  let pdf = null;
  if (ext === ".pdf") {
    pdf = artifact;
  } else if (ext === ".odt" || ext === ".docx") {
    const soffice = spawnSync("which", ["soffice"], { encoding: "utf8" });
    if (soffice.status !== 0) return { pages: [], note: "LibreOffice (soffice) not found — open the artifact manually" };
    spawnSync(
      "soffice",
      ["--headless", "--convert-to", "pdf", "--outdir", entryDir, artifact],
      { encoding: "utf8", timeout: 120000 },
    );
    pdf = path.join(entryDir, path.basename(artifact, ext) + ".pdf");
    if (!fs.existsSync(pdf)) return { pages: [], note: "LibreOffice conversion failed" };
  } else {
    return { pages: [], note: "open the artifact in a browser" };
  }
  const poppler = spawnSync("which", ["pdftoppm"], { encoding: "utf8" });
  if (poppler.status !== 0) return { pages: [], note: "pdftoppm not found — PDF page images skipped" };
  const pagesDir = path.join(entryDir, "pages");
  fs.mkdirSync(pagesDir, { recursive: true });
  spawnSync("pdftoppm", ["-png", "-r", "70", pdf, path.join(pagesDir, "page")], {
    encoding: "utf8",
    timeout: 120000,
  });
  const pages = fs
    .readdirSync(pagesDir)
    .filter((f) => f.endsWith(".png"))
    .sort()
    .map((f) => path.join("pages", f));
  return { pages, note: "" };
}

/* ──────────────────────────── review sheet ────────────────────────────── */

function buildReviewHtml(manifest) {
  const ENTITIES = {
    "&": "\x26amp;",
    "<": "\x26lt;",
    ">": "\x26gt;",
    '"': "\x26quot;",
  };
  const esc = (s) =>
    String(s).replace(/[&<>"]/g, (c) => ENTITIES[c]);
  const gateTable = (gates) => `
    <table class="gates"><tbody>
      ${gates
        .map(
          (g) =>
            `<tr class="${g.pass ? "pass" : "fail"}"><td>${g.pass ? "✓" : "✗"}</td><td>${esc(g.name)}</td><td>${esc(g.detail)}</td></tr>`,
        )
        .join("")}
    </tbody></table>`;

  const sections = [];
  sections.push(`<h1>Markdown Viewditor — review sheet</h1>
    <p>Run ${esc(manifest.runId)} · ${manifest.entries.length} exports ·
    ${manifest.renders.length} walkthrough renders · generated ${esc(manifest.generated)}.
    Gates are mechanical; everything shown here is what still wants a human eye.
    Pass criterion for the images: <em>reads top to bottom and every example
    looks as the fixture itself says</em> (TEST-PLAN.md S1.7/S2.2/S2.6).</p>`);

  sections.push("<h2>Export matrix (S7)</h2>");
  for (const e of manifest.entries) {
    sections.push(`
      <details open>
        <summary><strong>${esc(e.id)}</strong> · ${esc(e.plan)} · ${esc(e.exporter)} · ${esc(e.theme)} ·
          ${e.gates.filter((g) => g.pass).length}/${e.gates.length} gates</summary>
        <p class="meta">artifact: <a href="${esc(e.relFile)}">${esc(e.relFile)}</a> ·
          options: <code>${esc(JSON.stringify(e.options))}</code>
          ${e.warnings?.length ? ` · warnings: ${esc(e.warnings.join("; "))}` : ""}</p>
        ${gateTable(e.gates)}
        <div class="pages">
          ${(e.pages ?? [])
            .map((p) => `<figure><img src="${esc(path.join(path.dirname(e.relFile), p))}" loading="lazy"><figcaption>${esc(p)}</figcaption></figure>`)
            .join("")}
        </div>
        ${e.pages?.length === 0 && e.pageNote ? `<p class="note">${esc(e.pageNote)}</p>` : ""}
      </details>`);
  }

  sections.push("<h2>Walkthrough renders (S1/S2/S2b)</h2>");
  for (const r of manifest.renders) {
    sections.push(`
      <details open>
        <summary><strong>${esc(r.id)}</strong> · ${esc(r.plan)} · ${esc(r.fixture)} @ ${esc(r.theme)} ·
          ${r.gates.filter((g) => g.pass).length}/${r.gates.length} gates</summary>
        ${gateTable(r.gates)}
        <figure><img src="${esc(r.relImage)}" loading="lazy"></figure>
      </details>`);
  }

  sections.push("<h2>Theme, color & layout contracts (S2/S2b)</h2>");
  for (const c of manifest.checks) {
    sections.push(`
      <details>
        <summary><strong>${esc(c.id)}</strong> · ${c.gates.filter((g) => g.pass).length}/${c.gates.length} gates</summary>
        ${gateTable(c.gates)}
        <pre class="notes">${esc(c.notes.join("\n"))}</pre>
      </details>`);
  }

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Review sheet — ${esc(manifest.runId)}</title>
<style>
  body { font: 14px/1.5 system-ui, sans-serif; margin: 2rem auto; max-width: 70rem; color: #16202c; background: #f6f8fa; }
  h1, h2 { font-weight: 650; }
  details { background: #fff; border: 1px solid #d6dde4; border-radius: 8px; padding: .6rem 1rem; margin: .8rem 0; }
  summary { cursor: pointer; }
  .meta, .note { color: #5a6a7a; }
  table.gates { border-collapse: collapse; width: 100%; margin: .5rem 0; }
  table.gates td { border-top: 1px solid #e6ebf0; padding: .2rem .5rem; vertical-align: top; }
  tr.fail td { color: #a4262c; }
  tr.pass td:first-child { color: #1a7f37; }
  .pages { display: flex; flex-wrap: wrap; gap: .8rem; }
  figure { margin: .4rem 0; }
  figure img { max-width: 420px; border: 1px solid #d6dde4; border-radius: 4px; background: #fff; }
  figcaption { color: #5a6a7a; font-size: 12px; }
  pre.notes { background: #f0f3f6; padding: .6rem; overflow-x: auto; font-size: 12px; }
</style></head><body>
${sections.join("\n")}
</body></html>`;
}

/* ──────────────────────────── main ────────────────────────────────────── */

async function main() {
  const runId = path.basename(outRoot);
  fs.mkdirSync(outRoot, { recursive: true });
  process.env.MDV_COMPILE_BIN = buildCompileCli();
  process.env.MDV_REVIEW_OUT = outRoot;

  console.log(`[out] ${outRoot}`);
  const server = await createServer({ configFile: harnessConfig });
  await server.listen();
  const baseUrl = server.resolvedUrls?.local[0];
  if (!baseUrl) {
    console.error("Could not determine the harness dev-server URL.");
    await server.close();
    process.exit(1);
  }

  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    console.error("Playwright (chromium) is not available — npm install && npx playwright install chromium");
    await server.close();
    process.exit(1);
  }
  const browser = await chromium.launch();

  const manifest = {
    runId,
    generated: new Date().toISOString(),
    entries: [],
    renders: [],
    checks: [],
    comparisons: [],
    cancelled: [],
  };
  const results = new Map(); // entry id → { file, bytes, metrics }
  let failures = 0;

  const harnessPage = async () => {
    const page = await browser.newPage();
    // External images are fulfilled with fixed bytes: TEST-PLAN 1.9's
    // remote photo (picsum.photos) returns a *different* photo per fetch,
    // which would make the zoom-leak byte-compare flaky. The varying photo
    // behavior stays a manual row. Everything else is local.
    await page.route(
      (url) =>
        url.protocol.startsWith("http") &&
        url.hostname !== "localhost" &&
        url.hostname !== "127.0.0.1",
      (route) =>
        route.fulfill({ status: 200, contentType: "image/png", body: STUB_PNG }),
    );
    page.on("pageerror", (err) => console.error(`  [harness] ${err.message}`));
    await page.goto(baseUrl);
    await page.waitForFunction(() => typeof window.exportDoc === "function");
    return page;
  };

  /* ── export matrix ─────────────────────────────────────────────────── */
  for (const entry of flag("--checks-only") ? [] : EXPORTS.filter(matches)) {
    const record = {
      id: entry.id,
      plan: entry.plan,
      fixture: entry.fixture,
      exporter: entry.exporter,
      theme: entry.theme,
      options: entry.options ?? {},
      warnings: [],
      gates: [],
      metrics: {},
      relFile: "",
      pages: [],
      pageNote: "",
    };
    const entryDir = path.join(outRoot, entry.id);
    fs.mkdirSync(entryDir, { recursive: true });
    const ext = EXPORTER_EXT[entry.exporter];
    const base = path.basename(FIXTURES[entry.fixture]).replace(/\.md$/, "");
    const savePath = path.join(entryDir, `${base}.${ext}`);
    record.relFile = path.relative(outRoot, savePath);

    const page = await harnessPage();
    try {
      const payload = {
        markdown: readFixture(entry.fixture),
        filePath: path.join(repoRoot, FIXTURES[entry.fixture]),
        fileName: `${base}.md`,
        ...themePayload(entry.theme),
        exporterId: entry.exporter,
        options: entry.options ?? {},
        savePath,
        pinClock: PIN_CLOCK,
      };
      const result = await page.evaluate((p) => window.exportDoc(p), payload);
      record.warnings = result.warnings ?? [];
      record.gates.push(
        gate("export completed", result.savedPath === savePath, result.savedPath ?? "(cancelled)"),
      );
      if (fs.existsSync(savePath)) {
        const bytes = fs.readFileSync(savePath);
        record.metrics.bytes = bytes.length;
        results.set(entry.id, {
          file: savePath,
          bytes: bytes.length,
          metrics: record.metrics,
        });
        recordGate(record, await gateArtifact(savePath, entry));
      } else {
        record.gates.push(gate("artifact written", false, savePath));
      }

      // Zoom-leak gate (TEST-PLAN 7.2): same export at screen zoom 2 must
      // be byte-identical — on-screen zoom must not leak into output.
      if (entry.zoomLeak) {
        const leakPath = path.join(entryDir, `zoom2.${ext}`);
        await page.evaluate(
          (p) => window.exportDoc(p),
          { ...payload, savePath: leakPath, screenZoom: 2 },
        );
        const same = fs.existsSync(leakPath) && (await artifactsEqual(savePath, leakPath));
        record.gates.push(
          gate("zoom does not leak into export (7.2)", same, `vs ${path.basename(leakPath)}`),
        );
      }

      // Cancel path (7.1/7.12): a cancelled save dialog writes nothing.
      const cancelPath = path.join(entryDir, `cancel.${ext}`);
      const cancelResult = await page.evaluate((p) => window.exportDoc(p), {
        ...payload,
        savePath: null,
      });
      manifest.cancelled.push(entry.id);
      record.gates.push(
        gate(
          "cancelled export writes nothing (7.1)",
          !fs.existsSync(cancelPath) && !cancelResult.savedPath,
          "",
        ),
      );
    } catch (e) {
      record.gates.push(gate("export completed", false, String(e)));
    } finally {
      await page.close();
    }

    const { pages, note } = convertToPdfPages(savePath, entryDir);
    record.pages = pages;
    record.pageNote = note;
    manifest.entries.push(record);
    const fails = record.gates.filter((g) => !g.pass).length;
    failures += fails;
    console.log(
      `[${fails ? "fail" : "ok"}] ${entry.id} — ${record.gates.length - fails}/${record.gates.length} gates`,
    );
    for (const g of record.gates.filter((g) => !g.pass)) console.log(`      ${fmtGate(g)}`);
  }

  /* ── comparative gates ─────────────────────────────────────────────── */
  if (!flag("--checks-only")) {
    for (const cmp of COMPARISONS.filter((c) => matches({ id: c.id, plan: c.plan }))) {
      const g = compareEntries(cmp, results);
      manifest.comparisons.push({ id: cmp.id, plan: cmp.plan, ...g });
      if (!g.pass) failures++;
      console.log(fmtGate(g));
    }
  }

  /* ── walkthrough renders + deterministic checks ────────────────────── */
  const renderPage = await harnessPage();
  const probePage = await browser.newPage();
  await probePage.setContent("<html><body></body></html>");

  const scratchPath = path.join(repoRoot, "review-scratch.md");
  const renderInto = async (markdown, filePath, themeId) => {
    const { html, warnings } = await renderPage.evaluate(
      (p) => window.renderDoc(p),
      {
        markdown,
        filePath,
        fileName: path.basename(filePath),
        ...themePayload(themeId),
      },
    );
    return { html, warnings };
  };

  const ctx = {
    render: (fixtureKey, themeId) =>
      renderInto(readFixture(fixtureKey), path.join(repoRoot, FIXTURES[fixtureKey]), themeId),
    renderScratch: (markdown, themeId) => renderInto(markdown, scratchPath, themeId),
    probe: async (html, fn, arg) => {
      await probePage.setContent(html, { waitUntil: "load" });
      return probePage.evaluate(fn, arg);
    },
    screenshot: async (html, name) => {
      const file = path.join(outRoot, `${name}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await probePage.setContent(html, { waitUntil: "load" });
      await probePage.evaluate(() => document.fonts.ready);
      const content = probePage.locator("body");
      await content.screenshot({ path: file, scale: "device" });
      return file;
    },
    themesFor: (fixtureKey) => {
      const themes = new Set(
        RENDERS.filter((r) => r.fixture === fixtureKey).map((r) => r.theme),
      );
      return [...themes];
    },
  };

  if (!flag("--skip-checks")) {
    for (const family of [
      ["structure", structureChecks],
      ["theme contracts", themeChecks],
      ["layout geometry", layoutChecks],
    ]) {
      try {
        const result = await family[1](ctx);
        manifest.checks.push({ id: family[0], ...result });
        const fails = result.gates.filter((g) => !g.pass).length;
        failures += fails;
        console.log(
          `[${fails ? "fail" : "ok"}] checks: ${family[0]} — ${result.gates.length - fails}/${result.gates.length} gates`,
        );
        for (const g of result.gates.filter((g) => !g.pass)) console.log(`      ${fmtGate(g)}`);
      } catch (e) {
        failures++;
        manifest.checks.push({
          id: family[0],
          gates: [gate("check family ran", false, String(e))],
          notes: [],
        });
        console.log(`[fail] checks: ${family[0]} — ${e}`);
      }
    }

    // Walkthrough screenshots (the human's S1.7/S2.2/S2.6 pass).
    for (const r of RENDERS.filter(matches)) {
      const { html } = await ctx.render(r.fixture, r.theme);
      const file = await ctx.screenshot(html, `renders/${r.fixture}-${r.theme}`);
      const rel = path.relative(outRoot, file);
      const record = {
        id: r.id,
        plan: r.plan,
        fixture: r.fixture,
        theme: r.theme,
        relImage: rel,
        gates: [],
      };
      const structure = manifest.checks.find((c) => c.id === "structure");
      record.gates.push(
        gate(
          `structure checks for ${r.fixture}`,
          (structure?.gates ?? [])
            .filter((g) => g.name.startsWith(`${r.fixture} @ ${r.theme}:`))
            .every((g) => g.pass),
          "see structure family",
        ),
      );
      manifest.renders.push(record);
    }
  }

  await probePage.close();
  await renderPage.close();
  await browser.close();
  await server.close();

  manifest.failures = failures;
  fs.writeFileSync(
    path.join(outRoot, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );
  fs.writeFileSync(path.join(outRoot, "review.html"), buildReviewHtml(manifest));

  console.log(
    `\n${manifest.entries.length} export(s), ${manifest.renders.length} render(s), ${failures} failing gate(s)`,
  );
  console.log(`review sheet: ${path.join(outRoot, "review.html")}`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack : String(err));
  process.exit(1);
});
