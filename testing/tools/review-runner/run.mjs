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
 *   node testing/tools/review-runner/run.mjs --browsers chromium,webkit
 *   node testing/tools/review-runner/run.mjs --update-baseline  # accept the current artifacts as baseline
 *
 * Output: testing/tools/review-runner/out/<run-id>/<engine>/ — artifacts,
 * page images — plus manifest.json, review.html and manual-plan.md (the
 * risk-scoped manual checklist) at the run root. Exit code 1 when any
 * gate fails.
 *
 * Engines: `chromium` (default — the review artifacts) and `webkit`
 * (Playwright's Safari-family engine; a second-engine divergence pass, not
 * the app's real WebKitGTK/WKWebView — see README "engines"). The WebKit
 * pass runs the check families plus the matrix entries flagged
 * `webkit: true`, and a hard cross-engine gate asserts the two engines
 * agree on every check they share.
 *
 * Requirements: `npm install`, Playwright's chromium
 * (`npx playwright install chromium`; webkit likewise for the second
 * pass — `testing/tools/review-runner/setup-webkit-libs.sh` fixes
 * rootless installs where system libs are missing), a Rust toolchain (the
 * PDF/raster backend is `src-tauri/examples/compile-typst`, built
 * automatically). Optional: LibreOffice (`soffice`) to open ODT/DOCX
 * contact sheets the same way a human would, poppler (`pdftoppm`) for PDF
 * page images, and `python3` for the DOCX schema gate (8.13).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { spawnSync } from "node:child_process";

import crypto from "node:crypto";

import {
  FIXTURES,
  EXPORTS,
  RENDERS,
  COMPARISONS,
  EXPORTER_EXT,
  THEMES,
} from "./matrix.mjs";
import { gateArtifact, compareEntries } from "./gates.mjs";
import { buildManualPlan } from "./manual-plan.mjs";
import {
  structureChecks,
  themeChecks,
  layoutChecks,
  crossEngineCompare,
} from "./checks.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../../..");
const harnessConfig = path.join(repoRoot, "scripts/docs-export/vite.config.ts");
const defaultOut = path.join(scriptDir, "out");
const baselinePath = path.join(scriptDir, "baseline.json");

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
const engines = opt("--browsers", "chromium")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
for (const engine of engines) {
  if (engine !== "chromium" && engine !== "webkit") {
    console.error(`unknown browser engine: ${engine} (use chromium, webkit)`);
    process.exit(2);
  }
}
const outRoot = path.resolve(
  opt(
    "--out",
    path.join(defaultOut, new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)),
  ),
);

const matches = (entry) =>
  only.length === 0 ||
  only.some(
    (needle) =>
      entry.id.includes(needle) ||
      (entry.plan && entry.plan.includes(needle)),
  );

if (flag("--list")) {
  for (const e of [...EXPORTS, ...RENDERS]) {
    console.log(`${e.id}\t(${e.plan})${e.webkit ? "\twebkit" : ""}`);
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

/** Natural-language dates (PDF header/footer dates change per run). */
const NATURAL_DATE =
  /(?:\d{4}-\d{2}-\d{2})|(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})|(?:\d{1,2} [A-Z][a-z]+ 20\d{2})|(?:[A-Z][a-z]+ \d{1,2}, 20\d{2})/g;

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
 *
 * Returns `{ equal, differing }` where `differing` names the parts that
 * disagree (empty when equal) — the gate detail carries it, so a failure
 * is triageable from the log alone (e.g. binary media vs. geometry XML).
 */
async function artifactsEqual(aPath, bPath) {
  const differing = [];
  const a = fs.readFileSync(aPath);
  const b = fs.readFileSync(bPath);
  if (a.equals(b)) return { equal: true, differing };
  const ext = path.extname(aPath).toLowerCase();
  if (![".odt", ".docx", ".zip"].includes(ext)) {
    return { equal: false, differing: ["(whole file — not a zip container)"] };
  }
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
    if (namesA.join("\n") !== namesB.join("\n")) {
      return { equal: false, differing: ["(part lists differ)"] };
    }
    for (const n of namesA) {
      const [ca, cb] = await Promise.all([
        za.files[n].async("uint8array"),
        zb.files[n].async("uint8array"),
      ]);
      const ba = Buffer.from(ca);
      const bb = Buffer.from(cb);
      if (ba.equals(bb)) continue;
      if (ba.includes(0) || bb.includes(0)) {
        differing.push(`${n} [binary]`); // binary parts: exact
        continue;
      }
      const normalize = (text) =>
        text.replace(ISO_DATE, "<date>").replace(MERMAID_ID, "<mmd-id>");
      if (normalize(ba.toString("utf8")) !== normalize(bb.toString("utf8"))) {
        differing.push(n);
      }
    }
    return { equal: differing.length === 0, differing };
  } catch {
    return { equal: false, differing: ["(unreadable zip container)"] };
  }
}

function readFixture(key) {
  return fs.readFileSync(path.join(repoRoot, FIXTURES[key]), "utf8");
}

/**
 * A stable content digest for the baseline diff (S0's "what changed").
 * Comparable across machines and runs. Normalized away: wall-clock
 * timestamps, Mermaid render-counter ids and content hashes, element
 * order, whitespace (line wrapping), every number inside markup tags
 * (geometry — integers differ per font metrics too) and baked font names
 * (the SVG text style pass writes the machine's resolved family).
 * Binary media contribute their names only — rasterization differs per
 * machine — and PDF text is compared as a sorted word multiset, since
 * extraction depends on the machine's fonts. What still moves the
 * digest: text content and structure. Pure geometry drift shows on the
 * rendered pages instead, which is where a human looks anyway.
 */
async function artifactDigest(file) {
  const hash = crypto.createHash("sha256");
  const normalize = (t) =>
    t
      .replace(ISO_DATE, "<date>")
      .replace(MERMAID_ID, "<mmd-id>")
      .replace(NATURAL_DATE, "<date>")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]*>/g, (tag) =>
        tag
          .replace(/\d+/g, "#")
          .replace(/font-family\s*[:=]\s*("[^"]*"|'[^']*'|[^;'">\s]+)/gi, "font-family=#"),
      )
      .replace(/\b\d+-[0-9a-f]{5,}\b/g, "<hash>")
      .replace(/\s+/g, "");
  const words = (t) =>
    t
      .replace(/[ﬁﬂﬀﬃﬄ]/g, (c) => ({ "ﬁ": "fi", "ﬂ": "fl", "ﬀ": "ff", "ﬃ": "ffi", "ﬄ": "ffl" })[c])
      .toLowerCase()
      .match(/[a-z]+/g) ?? [];
  const ext = path.extname(file).toLowerCase();
  if ([".odt", ".docx", ".zip"].includes(ext)) {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    for (const name of Object.keys(zip.files).sort()) {
      if (zip.files[name].dir) continue;
      hash.update(name);
      const bytes = await zip.files[name].async("nodebuffer");
      if (bytes.includes(0)) {
        // Media: rasterization (and thus the bytes) differs per machine —
        // the file name is the machine-independent signal.
        continue;
      }
      hash.update(normalize(bytes.toString("utf8")));
    }
  } else if (ext === ".pdf") {
    const body = execFile("pdftotext", [file, "-"]) ?? "";
    if (body === "") {
      hash.update(fs.readFileSync(file)); // no poppler — raw bytes
    } else {
      hash.update(words(body).sort().join(" "));
    }
  } else {
    hash.update(normalize(fs.readFileSync(file).toString("utf8")));
  }
  return `sha256:${hash.digest("hex")}`;
}

function execFile(cmd, args) {
  try {
    return spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .stdout;
  } catch {
    return null;
  }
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

/** Committed baseline for the S0 delta review (see `--update-baseline`). */
const baseline = fs.existsSync(baselinePath)
  ? JSON.parse(fs.readFileSync(baselinePath, "utf8"))
  : { entries: {} };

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

  const engineNames = Object.keys(manifest.engines);
  const sections = [];
  const totalExports = engineNames.reduce(
    (n, e) => n + manifest.engines[e].entries.length,
    0,
  );
  sections.push(`<h1>Markdown Viewditor — review sheet</h1>
    <p>Run ${esc(manifest.runId)} · engines: ${esc(engineNames.join(", "))} ·
    ${totalExports} exports · generated ${esc(manifest.generated)}.
    Gates are mechanical; everything shown here is what still wants a human eye.
    Pass criterion for the images: <em>reads top to bottom and every example
    looks as the fixture itself says</em> (TEST-PLAN.md S0).
    The <a href="manual-plan.md">manual checklist</a> scopes this release's
    manual pass; entries marked <strong>changed</strong> differ from the
    committed baseline — review those plus a sample of the rest.
    ${engineNames.length > 1 ? "Chromium artifacts are the review copy; other engines are divergence reference." : ""}</p>`);

  if (manifest.crossEngine) {
    const x = manifest.crossEngine;
    sections.push(`<h2>Cross-engine agreement</h2>
      <p class="meta">${x.gates.filter((g) => g.pass).length}/${x.gates.length} agreement gates ·
      ${x.deltas.length} recorded engine difference(s)</p>
      ${gateTable(x.gates)}
      ${
        x.deltas.length
          ? `<pre class="notes">${esc(
              x.deltas.map((d) => `${d.key}: ${d.values} — ${d.reason}`).join("\n"),
            )}</pre>`
          : ""
      }`);
  }

  for (const engine of engineNames) {
    const pass = manifest.engines[engine];
    const label = engineNames.length > 1 ? ` (${engine})` : "";

    sections.push(`<h2>Export matrix${label}</h2>`);
    for (const e of pass.entries) {
      sections.push(`
      <details open>
        <summary><strong>${esc(e.id)}</strong> · ${esc(e.plan)} · ${esc(e.exporter)} · ${esc(e.theme)} ·
          ${e.gates.filter((g) => g.pass).length}/${e.gates.length} gates${e.changed ? " · <strong>changed</strong>" : ""}</summary>
        <p class="meta">artifact: <a href="${esc(path.join(engine, e.relFile))}">${esc(e.relFile)}</a> ·
          options: <code>${esc(JSON.stringify(e.options))}</code>
          ${e.warnings?.length ? ` · warnings: ${esc(e.warnings.join("; "))}` : ""}</p>
        ${gateTable(e.gates)}
        <div class="pages">
          ${(e.pages ?? [])
            .map((p) => `<figure><img src="${esc(path.join(engine, path.dirname(e.relFile), p))}" loading="lazy"><figcaption>${esc(p)}</figcaption></figure>`)
            .join("")}
        </div>
        ${e.pages?.length === 0 && e.pageNote ? `<p class="note">${esc(e.pageNote)}</p>` : ""}
      </details>`);
    }

    sections.push(`<h2>Walkthrough renders${label}</h2>`);
    for (const r of pass.renders) {
      sections.push(`
      <details open>
        <summary><strong>${esc(r.id)}</strong> · ${esc(r.plan)} · ${esc(r.fixture)} @ ${esc(r.theme)} ·
          ${r.gates.filter((g) => g.pass).length}/${r.gates.length} gates</summary>
        ${gateTable(r.gates)}
        <figure><img src="${esc(path.join(engine, r.relImage))}" loading="lazy"></figure>
      </details>`);
    }

    sections.push(`<h2>Theme, color & layout contracts${label}</h2>`);
    for (const c of pass.checks) {
      sections.push(`
      <details>
        <summary><strong>${esc(c.id)}</strong> · ${c.gates.filter((g) => g.pass).length}/${c.gates.length} gates</summary>
        ${gateTable(c.gates)}
        <pre class="notes">${esc(c.notes.join("\n"))}</pre>
      </details>`);
    }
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

/* ──────────────────────────── one engine pass ─────────────────────────── */

async function runEnginePass({
  engine,
  browserType,
  baseUrl,
  engineRoot,
  contactSheets,
}) {
  const results = new Map(); // entry id → { file, bytes, metrics }
  const pass = { entries: [], renders: [], checks: [], comparisons: [] };
  let failures = 0;

  const browser = await browserType.launch();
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
  const exportEntries = flag("--checks-only")
    ? []
    : EXPORTS.filter(matches).filter(
        (entry) => engine === "chromium" || entry.webkit,
      );
  for (const entry of exportEntries) {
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
    const entryDir = path.join(engineRoot, entry.id);
    fs.mkdirSync(entryDir, { recursive: true });
    const ext = EXPORTER_EXT[entry.exporter];
    const base = path.basename(FIXTURES[entry.fixture]).replace(/\.md$/, "");
    const savePath = path.join(entryDir, `${base}.${ext}`);
    record.relFile = path.relative(engineRoot, savePath);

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
        // S0 delta review: what changed since the committed baseline.
        record.digest = await artifactDigest(savePath);
        record.changed =
          (baseline.entries?.[entry.id]?.digest ?? null) !== record.digest;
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
        let same = false;
        let leakDetail = `vs ${path.basename(leakPath)}`;
        if (fs.existsSync(leakPath)) {
          const cmp = await artifactsEqual(savePath, leakPath);
          same = cmp.equal;
          if (!cmp.equal) {
            leakDetail += ` — differs in: ${cmp.differing.slice(0, 6).join(", ")}`;
          }
        }
        record.gates.push(
          gate("zoom does not leak into export (7.2)", same, leakDetail),
        );
      }

      // Cancel path (7.1/7.12): a cancelled save dialog writes nothing.
      const cancelResult = await page.evaluate((p) => window.exportDoc(p), {
        ...payload,
        savePath: null,
      });
      record.gates.push(
        gate(
          "cancelled export writes nothing (7.1)",
          !cancelResult.savedPath,
          "",
        ),
      );
    } catch (e) {
      record.gates.push(gate("export completed", false, String(e)));
    } finally {
      await page.close();
    }

    if (contactSheets) {
      const { pages, note } = convertToPdfPages(savePath, entryDir);
      record.pages = pages;
      record.pageNote = note;
    } else {
      record.pageNote = "contact sheets produced for the chromium pass";
    }
    pass.entries.push(record);
    const fails = record.gates.filter((g) => !g.pass).length;
    failures += fails;
    console.log(
      `[${fails ? "fail" : "ok"}] ${engine} ${entry.id} — ${record.gates.length - fails}/${record.gates.length} gates`,
    );
    for (const g of record.gates.filter((g) => !g.pass)) console.log(`      ${fmtGate(g)}`);
  }

  /* ── comparative gates (both members must have run in this engine) ── */
  const ranIds = new Set([...results.keys()]);
  for (const cmp of COMPARISONS.filter((c) => matches({ id: c.id, plan: c.plan }))) {
    if (!ranIds.has(cmp.a) || !ranIds.has(cmp.b)) continue;
    const g = compareEntries(cmp, results);
    pass.comparisons.push({ id: cmp.id, plan: cmp.plan, ...g });
    if (!g.pass) failures++;
    console.log(
      `[${g.pass ? "ok  " : "FAIL"}] ${engine} comparison ${g.name}${g.detail ? ` — ${g.detail}` : ""}`,
    );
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
      const file = path.join(engineRoot, `${name}.png`);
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
        pass.checks.push({ id: family[0], ...result });
        const fails = result.gates.filter((g) => !g.pass).length;
        failures += fails;
        console.log(
          `[${fails ? "fail" : "ok"}] ${engine} checks: ${family[0]} — ${result.gates.length - fails}/${result.gates.length} gates`,
        );
        for (const g of result.gates.filter((g) => !g.pass)) console.log(`      ${fmtGate(g)}`);
      } catch (e) {
        failures++;
        pass.checks.push({
          id: family[0],
          gates: [gate("check family ran", false, String(e))],
          notes: [],
        });
        console.log(`[fail] ${engine} checks: ${family[0]} — ${e}`);
      }
    }

    // Walkthrough screenshots (the human's S1.7/S2.2/S2.6 pass).
    for (const r of RENDERS.filter(matches)) {
      const { html } = await ctx.render(r.fixture, r.theme);
      const file = await ctx.screenshot(html, `renders/${r.fixture}-${r.theme}`);
      const rel = path.relative(engineRoot, file);
      const record = {
        id: r.id,
        plan: r.plan,
        fixture: r.fixture,
        theme: r.theme,
        relImage: rel,
        gates: [],
      };
      const structure = pass.checks.find((c) => c.id === "structure");
      record.gates.push(
        gate(
          `structure checks for ${r.fixture}`,
          (structure?.gates ?? [])
            .filter((g) => g.name.startsWith(`${r.fixture} @ ${r.theme}:`))
            .every((g) => g.pass),
          "see structure family",
        ),
      );
      pass.renders.push(record);
    }
  }

  await probePage.close();
  await renderPage.close();
  await browser.close();
  return { pass, failures };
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

  let playwright;
  try {
    playwright = await import("playwright");
  } catch {
    console.error("Playwright is not available — npm install && npx playwright install chromium");
    await server.close();
    process.exit(1);
  }

  const manifest = {
    runId,
    generated: new Date().toISOString(),
    engines: {},
  };
  let failures = 0;

  for (const [index, engine] of engines.entries()) {
    const engineRoot = path.join(outRoot, engine);
    fs.mkdirSync(engineRoot, { recursive: true });
    const { pass, failures: engineFailures } = await runEnginePass({
      engine,
      browserType: playwright[engine],
      baseUrl,
      engineRoot,
      // Contact sheets are the human review copy — produced once, for the
      // first engine (chromium by default).
      contactSheets: index === 0,
    });
    manifest.engines[engine] = pass;
    failures += engineFailures;
  }

  if (Object.keys(manifest.engines).length > 1) {
    const cross = crossEngineCompare(manifest.engines);
    manifest.crossEngine = cross;
    const crossFails = cross.gates.filter((g) => !g.pass).length;
    failures += crossFails;
    console.log(
      `[${crossFails ? "fail" : "ok"}] cross-engine — ${cross.gates.length - crossFails}/${cross.gates.length} agreement gates, ${cross.deltas.length} recorded difference(s)`,
    );
    for (const g of cross.gates.filter((g) => !g.pass)) console.log(`      ${fmtGate(g)}`);
    for (const d of cross.deltas) console.log(`      note ${d.key}: ${d.values} — ${d.reason}`);
  }

  await server.close();

  // S0 delta review + the risk-scoped manual checklist.
  const referencePass = manifest.engines[engines[0]];
  const changedEntries = referencePass.entries
    .filter((e) => e.changed)
    .map((e) => e.id);
  fs.writeFileSync(
    path.join(outRoot, "manual-plan.md"),
    buildManualPlan({ changedEntries }),
  );
  if (flag("--update-baseline")) {
    // Merge — a subset run accepts its entries without dropping the rest.
    const entries = { ...(baseline.entries ?? {}) };
    for (const e of referencePass.entries) {
      if (e.digest) entries[e.id] = { digest: e.digest, file: e.relFile };
    }
    fs.writeFileSync(baselinePath, `${JSON.stringify({ entries }, null, 2)}\n`);
    console.log(`baseline updated: ${path.relative(repoRoot, baselinePath)}`);
  }
  if (changedEntries.length > 0) {
    console.log(`changed since baseline: ${changedEntries.join(", ")}`);
  }

  manifest.failures = failures;
  fs.writeFileSync(
    path.join(outRoot, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );
  fs.writeFileSync(path.join(outRoot, "review.html"), buildReviewHtml(manifest));

  // Pointer to the newest run's sheet — the stable path the TEST-PLAN
  // quotes. A plain redirect (not a symlink) so it works on Windows and
  // survives artifact downloads as long as the out/ tree moves together.
  const runDirName = path.basename(outRoot);
  const escAttr = (s) =>
    String(s).replace(/[&<>"]/g, (c) =>
      ({ "&": "\x26amp;", "<": "\x26lt;", ">": "\x26gt;", '"': "\x26quot;" })[c],
    );
  fs.writeFileSync(
    path.join(path.dirname(outRoot), "latest.html"),
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">` +
      `<meta http-equiv="refresh" content="0; url=${escAttr(`${runDirName}/review.html`)}">` +
      `<title>Latest review sheet</title></head><body>` +
      `<a href="${escAttr(`${runDirName}/review.html`)}">Review sheet — ${escAttr(runDirName)}</a>` +
      `</body></html>\n`,
  );

  const totalExports = Object.values(manifest.engines).reduce(
    (n, p) => n + p.entries.length,
    0,
  );
  console.log(
    `\n${totalExports} export(s) across ${engines.length} engine(s), ${failures} failing gate(s)`,
  );
  console.log(`review sheet: ${path.join(outRoot, "review.html")}`);
  console.log(`(always: ${path.join(path.dirname(outRoot), "latest.html")})`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack : String(err));
  process.exit(1);
});
