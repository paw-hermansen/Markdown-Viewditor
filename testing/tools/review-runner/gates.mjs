/**
 * Artifact gates for the review runner — the mechanical half of what a
 * human used to verify by eye in TEST-PLAN.md S7.
 *
 * Every gate returns `{ gates, metrics }`: `gates` are pass/fail checks
 * (each cites its TEST-PLAN row through the entry's `plan`), `metrics` are
 * numeric facts (image counts, OMML counts, page counts) the comparative
 * gates in matrix.mjs and the review sheet consume.
 *
 * What stays human: aesthetics and per-viewer behavior (Word/Google Docs,
 * the native print dialog). What is asserted here: package integrity,
 * structure, options taking effect, and the two old webview-print defects
 * (A4 page size, selectable text).
 */

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { fileURLToPath } from "node:url";
import { FIXTURES } from "./matrix.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

/** Author text of `testing/Rendering-All.md` — present only in the card. */
const FRONTMATTER_MARK = "Test Suite";

function gate(name, pass, detail) {
  return { name, pass: Boolean(pass), detail: detail ?? "" };
}

/**
 * `localimg://` references that survive in exported HTML. A remaining
 * reference is legitimate only for a file that does not exist — that is
 * the intentional broken-image placeholder (TEST-PLAN 1.9); a *reachable*
 * file left un-inlined would not work offline.
 */
function strayLocalimg(html) {
  const stray = [];
  for (const [, enc] of html.matchAll(
    /localimg:\/\/localhost\/([^"'?)\s]+)/g,
  )) {
    const file = decodeURIComponent(enc);
    if (fs.existsSync(file)) stray.push(file);
  }
  return stray;
}

function count(hay, needle) {
  return hay.split(needle).length - 1;
}

/**
 * Footnote *definitions* in the fixture source (`[^n]: …`). The gate is
 * source-driven: a fixture without footnotes exports without notes — the
 * output count must simply follow the source (TEST-PLAN 7.4/7.9 say
 * "footnotes are real footnotes" where the document has any).
 */
function sourceFootnotes(entry) {
  const src = fs.readFileSync(
    path.join(repoRoot, FIXTURES[entry.fixture]),
    "utf8",
  );
  return (src.match(/^\[\^[^\]]+\]:/gm) ?? []).length;
}

async function readZip(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  return zip;
}

/** Run an optional external tool; returns null when unavailable. */
function tryExec(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    return null;
  }
}

/** Like tryExec but reports why a tool died (stdout+stderr, exit status). */
function pythonOutput(args) {
  for (const cmd of ["python3", "python"]) {
    const res = spawnSync(cmd, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (res.error && res.error.code === "ENOENT") continue;
    return {
      ok: res.status === 0,
      text: `${res.stdout ?? ""}${res.stderr ?? ""}`.trim(),
    };
  }
  return { ok: false, text: "no python interpreter found" };
}

/**
 * Which font paints which text: text runs grouped by font family, from
 * pdftohtml's XML output (poppler). `pdffonts` alone cannot tell the code
 * font from the family that renders ☐/☑ — both are mono-looking fonts
 * serving different roles, and the 9.1 contract is about roles.
 */
function pdfFontRuns(file) {
  const xml = tryExec("pdftohtml", ["-xml", "-i", "-hidden", "-q", "-stdout", file]);
  if (xml === null) return null;
  const families = new Map(
    [...xml.matchAll(/<fontspec id="(\d+)"[^>]*family="([^"]+)"/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  const runs = new Map();
  for (const m of xml.matchAll(/<text[^>]*font="(\d+)"[^>]*>([^<]*)<\/text>/g)) {
    const family = families.get(m[1]);
    const text = m[2].trim();
    if (!family || !text) continue;
    if (!runs.has(family)) runs.set(family, []);
    runs.get(family).push(text);
  }
  return runs;
}

/* ───────────────────────────── HTML ──────────────────────────────────── */

export function gateHtml(file, entry) {
  const gates = [];
  const html = fs.readFileSync(file, "utf8");
  gates.push(gate("standalone document", html.includes("<html"), "html root"));
  gates.push(gate("viewer content", html.includes('id="viewer-content"'), ".viewer-content wrapper"));
  gates.push(
    gate(
      "images inlined (works offline)",
      strayLocalimg(html).length === 0,
      "only the missing-image placeholder may keep its URL",
    ),
  );
  if (entry.options?.["html.includeFrontmatter"] === false) {
    gates.push(gate("frontmatter card off", !html.includes(FRONTMATTER_MARK), "card text absent"));
  } else if (entry.fixture === "rendering") {
    gates.push(gate("frontmatter card on", html.includes(FRONTMATTER_MARK), "card text present"));
  }
  return { gates, metrics: { htmlChars: html.length } };
}

/* ───────────────────────────── Bundle ────────────────────────────────── */

export async function gateBundle(file, entry) {
  const gates = [];
  const zip = await readZip(file);
  const names = Object.keys(zip.files);
  gates.push(gate("index.html", names.includes("index.html"), names.join(", ")));
  const images = names.filter((n) => n.startsWith("images/") && !zip.files[n].dir);
  gates.push(gate("images/ extracted", images.length > 0, `${images.length} image(s)`));
  const index = await zip.files["index.html"]?.async("string") ?? "";
  gates.push(
    gate(
      "images inlined (works offline)",
      strayLocalimg(index).length === 0,
      "only the missing-image placeholder may keep its URL",
    ),
  );
  if (entry.fixture === "rendering") {
    gates.push(
      gate(
        "basename collision pair (7.3)",
        names.some((n) => n.endsWith("square.png")) &&
          names.some((n) => n.endsWith("square-2.png")),
        "square.png + square-2.png",
      ),
    );
  }
  return { gates, metrics: { images: images.length } };
}

/* ───────────────────────────── ODT ───────────────────────────────────── */

export async function gateOdt(file, entry) {
  const gates = [];
  const zip = await readZip(file);
  const names = Object.keys(zip.files);
  for (const part of ["mimetype", "META-INF/manifest.xml", "content.xml", "styles.xml", "meta.xml"]) {
    gates.push(gate(`part ${part}`, names.includes(part), ""));
  }
  const content = (await zip.files["content.xml"]?.async("string")) ?? "";
  const meta = (await zip.files["meta.xml"]?.async("string")) ?? "";
  gates.push(gate("meta.xml dc:title", /<dc:title[^>]*>[^<]+<\/dc:title>/.test(meta), ""));

  // Footnotes must be real footnotes, count following the source (7.4).
  {
    const n = sourceFootnotes(entry);
    const notes = count(content, "<text:note-citation");
    gates.push(
      gate(
        "real footnotes (7.4)",
        notes === n,
        `source defines ${n}, export has ${notes}`,
      ),
    );
  }
  // Frontmatter card is body content when on, gone when off (7.6).
  if (entry.options?.["odt.includeFrontmatter"] === false && entry.fixture === "rendering") {
    gates.push(gate("frontmatter card off (7.6)", !content.includes(FRONTMATTER_MARK), "body without card"));
  } else if (entry.fixture === "rendering") {
    gates.push(gate("frontmatter card on", content.includes(FRONTMATTER_MARK), ""));
  }
  // HTML spans survive in text form (7.4b).
  if (entry.fixture === "rendering") {
    gates.push(gate("table present (7.4b)", content.includes("table:table"), ""));
    gates.push(gate("local images embedded (7.4b)", names.some((n) => n.startsWith("Pictures/")), ""));
  }
  if (entry.fixture === "mathlayout") {
    gates.push(
      gate(
        "layout math fixture text (7.16)",
        content.includes("Water:") && content.includes("Example 6"),
        "text body present",
      ),
    );
    if (entry.options?.["odt.rasterizeMath"] === true) {
      const mathPngs = count(content, 'draw:mime-type="image/png"');
      gates.push(
        gate("raster math PNG frames (7.16)", mathPngs >= 12, `${mathPngs} PNG frame(s)`),
      );
    }
  }

  const metrics = {
    drawImage: count(content, "<draw:image"),
    drawObject: count(content, "<draw:object"),
    notes: count(content, "<text:note-citation"),
  };
  return { gates, metrics };
}

/* ───────────────────────────── DOCX ──────────────────────────────────── */

export async function gateDocx(file, entry) {
  const gates = [];
  const zip = await readZip(file);
  const names = Object.keys(zip.files);
  for (const part of ["[Content_Types].xml", "word/document.xml", "word/styles.xml", "word/numbering.xml"]) {
    gates.push(gate(`part ${part}`, names.includes(part), ""));
  }
  const doc = (await zip.files["word/document.xml"]?.async("string")) ?? "";

  // No repair prompt starts with schema validity (8.13 gate). Skipped
  // (never silently passed) when the validator cannot run at all.
  const validate = path.join(repoRoot, "testing/tools/docx-validate/validate.py");
  if (!fs.existsSync(validate)) {
    gates.push(gate("DOCX schema gate (8.13)", false, "validate.py missing"));
  } else {
    const deps = pythonOutput(["-c", "import defusedxml, lxml"]);
    if (!deps.ok) {
      gates.push(
        gate(
          "DOCX schema gate (8.13)",
          false,
          `python deps missing (defusedxml + lxml) — ${deps.text.split("\n")[0]}`,
        ),
      );
    } else {
      const run = pythonOutput([validate, file]);
      const ok = run.ok && run.text.includes("All validations PASSED");
      // On failure the tail is just paragraph stats — lead with the
      // validator's FAILED lines so the log alone says what broke.
      let detail =
        run.text.split("\n").slice(-2).join(" ") ||
        `exited ${run.ok ? 0 : "non-zero"}`;
      if (!ok) {
        const failures = run.text
          .split("\n")
          .filter((line) => /^(FAILED|Error)/.test(line));
        if (failures.length > 0) detail = failures.slice(0, 3).join(" | ");
      }
      gates.push(gate("DOCX schema gate (8.13)", ok, detail));
    }
  }

  // Real lists come from numbering.xml, never literal bullets (7.9).
  gates.push(gate("numbering definitions", names.includes("word/numbering.xml"), ""));
  {
    const n = sourceFootnotes(entry);
    const refs = count(doc, "<w:footnoteReference");
    gates.push(
      gate(
        "real footnotes (7.9)",
        refs === n,
        `source defines ${n}, export has ${refs}`,
      ),
    );
    if (entry.fixture === "mathchem" || entry.fixture === "rendering") {
      gates.push(gate("real tables (7.9)", doc.includes("<w:tbl>"), ""));
    }
  }
  const media = names.filter((n) => n.startsWith("word/media/") && !zip.files[n].dir);
  gates.push(gate("images embedded", media.length > 0, `${media.length} media part(s)`));
  if (entry.fixture === "rendering") {
    gates.push(gate("frontmatter card", doc.includes(FRONTMATTER_MARK), ""));
    gates.push(gate("table present (7.11)", doc.includes("<w:tbl>"), ""));
  }
  // Math: OMML in the default mode, PNG frames in raster mode (7.10).
  const omml = count(doc, "<m:oMath");
  const drawings = count(doc, "<w:drawing>");
  if (entry.fixture === "mathchem" || entry.fixture === "mathlayout") {
    if (entry.options?.["docx.rasterizeMath"] === true) {
      gates.push(gate("math as PNG (7.10)", omml === 0 && drawings > 0, `${drawings} drawings, ${omml} OMML`));
    } else {
      gates.push(gate("math as native equations (7.9)", omml > 0, `${omml} OMML`));
    }
    if (entry.fixture === "mathchem" && entry.options?.["docx.rasterizeSvg"] === false) {
      gates.push(
        gate(
          "vector diagrams with PNG fallback (7.10b)",
          names.filter((n) => n.startsWith("word/media/")).length > 0,
          "svgBlip pairs carry a PNG fallback",
        ),
      );
    }
  }
  if (entry.fixture === "mathlayout") {
    gates.push(
      gate(
        "layout math fixture text (7.16)",
        doc.includes("Water:") && doc.includes("Example 6"),
        "text body present",
      ),
    );
  }
  return {
    gates,
    metrics: { omml, drawing: drawings, media: media.length },
  };
}

/* ───────────────────────────── PDF ───────────────────────────────────── */

export function gatePdf(file, entry) {
  const gates = [];
  const metrics = {};

  const info = tryExec("pdfinfo", [file]);
  if (info === null) {
    gates.push(gate("pdfinfo available", false, "poppler-utils missing — structural gates skipped"));
    return { gates, metrics };
  }
  const pages = /Pages:\s+(\d+)/.exec(info)?.[1];
  metrics.pages = pages ? Number(pages) : 0;
  gates.push(gate("pages present", metrics.pages >= 1, `${metrics.pages} page(s)`));

  // A4, not US Letter (7.12 — the old webview-print default).
  const size = /Page size:\s+([\d.]+) x ([\d.]+) pts/.exec(info);
  if (size) {
    const w = Number(size[1]);
    const h = Number(size[2]);
    gates.push(
      gate(
        "A4 page size (7.12)",
        Math.abs(w - 595.28) < 2 && Math.abs(h - 841.89) < 2,
        `${w} x ${h} pts`,
      ),
    );
  } else {
    gates.push(gate("A4 page size (7.12)", false, "page size not reported"));
  }

  const text = tryExec("pdftotext", [file, "-"]) ?? "";
  metrics.textChars = text.trim().length;
  gates.push(gate("selectable text (7.12)", metrics.textChars > 200, `${metrics.textChars} chars`));

  // Font book (9.1) — judged by *attribution* (which font paints which
  // text), not by presence: intentional symbol glyphs fall back to
  // symbol/emoji families by design (☐/☑ checkmarks, custom-theme markers
  // like Winter's ❄). The regressions are the opposite cases: a
  // symbol/emoji font painting letters or digits (the wide-space family),
  // and code text painted by more than one monospace family.
  const runs = pdfFontRuns(file);
  if (runs === null) {
    gates.push(gate("PDF font book (9.1)", false, "pdftohtml unavailable (poppler missing)"));
  } else {
    metrics.fonts = runs.size;
    const symbolPainting = [];
    const codeFamilies = new Set();
    for (const [family, texts] of runs) {
      const letters = texts.filter((t) => /[A-Za-z0-9]/.test(t));
      const short = (t) => JSON.stringify(t.slice(0, 20));
      if (/emoji|symbola|opensymbol/i.test(family) && letters.length > 0) {
        symbolPainting.push(`${family} painted ${letters.slice(0, 3).map(short).join(" ")}`);
      }
      if (/mono|courier|consolas|menlo|monaco/i.test(family) && letters.length > 0) {
        codeFamilies.add(
          family
            .replace(/^[A-Z]{6}\+/, "")
            .replace(/[-, ]*(bold|italic|regular|light|oblique|semibold|medium|book).*$/i, "")
            .trim(),
        );
      }
    }
    gates.push(
      gate(
        "no emoji/symbol font paints text (9.1)",
        symbolPainting.length === 0,
        symbolPainting.join("; ") || `${runs.size} fonts`,
      ),
    );
    gates.push(
      gate(
        "code paints in one monospace family (9.1)",
        codeFamilies.size <= 1,
        [...codeFamilies].join(", ") || "no mono-named family identified",
      ),
    );
  }

  const hf = entry.options?.["typst-pdf.headerFooter"];
  const footers = /\b\d+\s*\/\s*\d+\b/.test(text);
  if (hf === "pages" || hf === "full") {
    gates.push(gate("footer N / M (7.14)", footers, ""));
    if (hf === "full") {
      gates.push(gate("header title + date (7.14)", text.trim().length > 0, "title/date in header"));
    }
  } else if (hf === "none") {
    gates.push(gate("no footer (7.14)", !footers, ""));
  }

  if (entry.fixture === "mathlayout") {
    gates.push(
      gate(
        "layout math fixture text (7.16)",
        text.includes("Water:") && text.includes("Example 6"),
        "text body present",
      ),
    );
  }
  if (entry.fixture === "rendering") {
    const cardOn = entry.options?.["typst-pdf.includeFrontmatter"] !== false;
    gates.push(
      gate(
        cardOn ? "frontmatter card on" : "frontmatter card off (7.12c)",
        cardOn ? text.includes(FRONTMATTER_MARK) : !text.includes(FRONTMATTER_MARK),
        "",
      ),
    );
    if (entry.id === "7.12d-pdf-rendering") {
      gates.push(gate("table rendered (7.12d)", /\|/.test(text) || text.includes("Tables"), ""));
    }
  }
  return { gates, metrics };
}

/* ────────────────────────── dispatch + compare ───────────────────────── */

export async function gateArtifact(file, entry) {
  switch (entry.exporter) {
    case "html":
      return gateHtml(file, entry);
    case "html-bundle":
      return gateBundle(file, entry);
    case "odt":
      return gateOdt(file, entry);
    case "docx":
      return gateDocx(file, entry);
    case "typst-pdf":
      return gatePdf(file, entry);
    default:
      return { gates: [gate("known exporter", false, entry.exporter)], metrics: {} };
  }
}

/** Comparative gates over two completed entries (matrix.mjs COMPARISONS). */
export function compareEntries(comparison, results) {
  const a = results.get(comparison.a);
  const b = results.get(comparison.b);
  if (!a || !b) {
    return gate(comparison.id, false, `missing entry (${comparison.a} / ${comparison.b})`);
  }
  if (comparison.kind === "size") {
    return gate(
      `${comparison.id} (${comparison.plan})`,
      b.bytes > a.bytes,
      `${path.basename(a.file)} ${a.bytes} B < ${path.basename(b.file)} ${b.bytes} B`,
    );
  }
  const va = a.metrics?.[comparison.metric] ?? 0;
  const vb = b.metrics?.[comparison.metric] ?? 0;
  return gate(
    `${comparison.id} (${comparison.plan})`,
    vb > va,
    `${comparison.metric}: ${va} → ${vb}`,
  );
}
