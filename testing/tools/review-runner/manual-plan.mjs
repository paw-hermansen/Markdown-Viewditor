/**
 * Manual-plan generator: turns the TEST-PLAN into a release checklist
 * scoped to what actually changed.
 *
 * - an **always-core** every release, on every platform;
 * - **risk-scoped rows**: each area maps code paths to the TEST-PLAN rows
 *   that guard it; rows only appear when their area changed since the last
 *   release tag;
 * - a **round-robin full platform**: each release one platform gets the
 *   full manual pass, rotating Linux → Windows → macOS, so every platform
 *   is fully covered within three releases;
 * - the artifacts whose content changed since the committed baseline
 *   (`baseline.json`) — the S0 review focuses on those plus a sample.
 *
 * Row ids refer to testing/TEST-PLAN.md.
 */

import { execFileSync } from "node:child_process";

/** Every release, every platform. */
export const ALWAYS_CORE = [
  ["S0", "review.html — entries marked *changed* + two unchanged samples"],
  ["1.1–1.3, 1.8", "launch, CLI file argument, anchors & links"],
  ["7.1, 7.7, 7.7b", "export confirmation dialog; print dialog + cancel"],
  ["8.5", "window/tabs/theme persistence across a restart"],
];

/**
 * Code area → the TEST-PLAN rows that guard it. Path prefixes are matched
 * against `git diff --name-only <last-tag>..HEAD`.
 */
export const RISK_AREAS = [
  {
    id: "tabs",
    rows: ["4.2 (tab state)", "4.3 (open/new)", "4.9 (drag)", "4.10 (move keys)", "4.11 (context menu)"],
    paths: ["src/lib/stores/tabs.svelte.ts", "src/lib/components/Layout/TabBar.svelte"],
  },
  {
    id: "file-io",
    rows: ["3.7 (save dialog)", "4.1 (odd fixtures)", "4.4 (unsaved dialogs)", "4.5 (read-only)", "4.6–4.8 (external change/delete)"],
    paths: ["src/lib/stores/file.svelte.ts", "src-tauri/src/commands/file.rs"],
  },
  {
    id: "editor",
    rows: ["3.1 (typing)", "3.2 (toolbar)", "3.4–3.5 (format document/paragraph)"],
    paths: ["src/lib/components/Editor/", "src/lib/utils/markdown-formatter"],
  },
  {
    id: "layout-view",
    rows: ["1.4–1.6 (split/view/scroll)", "2b.1 (layout walkthrough)", "2b.3 (scroll through layout)"],
    paths: ["src/lib/components/Layout/AppLayout.svelte", "src/lib/extensions/layout/", "src/lib/utils/scroll-sync"],
  },
  {
    id: "links-images",
    rows: ["1.8 (links)", "1.9 (images incl. remote photo)"],
    paths: ["src/lib/export/image-src.ts", "src/lib/export/images.ts", "src/lib/utils/markdown.ts"],
  },
  {
    id: "render-ext",
    rows: ["2.1, 2.3–2.6 (math/mermaid/SMILES/vega glances)", "S0 walkthrough renders"],
    paths: ["src/lib/extensions/math", "src/lib/extensions/mermaid/", "src/lib/extensions/smiles/", "src/lib/extensions/vega-lite/", "src/lib/utils/markdown.ts"],
  },
  {
    id: "zoom-theme",
    rows: ["5.1–5.5 (zoom)", "5.6–5.7 (themes)"],
    paths: ["src/lib/stores/zoom.svelte.ts", "src/lib/utils/zoom-scroll-anchor", "src/lib/utils/themes.ts", "src/lib/styles/", "docs/themes/"],
  },
  {
    id: "levels",
    rows: ["6.1–6.6 (compatibility levels)"],
    paths: ["src/lib/utils/markdown-levels", "src/lib/extensions/lint"],
  },
  {
    id: "export-docx",
    rows: ["7.9 (Word/Google Docs open)", "7.10–7.10b (raster/vector math)"],
    paths: ["src/lib/export/docx/", "src/lib/export/exporters/docx.ts"],
  },
  {
    id: "export-pdf",
    rows: ["7.13 (theme select)", "7.14 (header & footer)", "9.1 (fonts)"],
    paths: ["src/lib/export/typst/", "src/lib/export/exporters/typst-pdf.ts", "src-tauri/src/commands/typst_export.rs"],
  },
  {
    id: "print",
    rows: ["7.7–7.8b (print dialog lifecycle)"],
    paths: ["src/lib/export/print-preview.ts", "src-tauri/src/commands/print_dialog.rs"],
  },
  {
    id: "warnings",
    rows: ["7.15–7.15b (warnings log)"],
    paths: ["src/lib/stores/warnings-log.svelte.ts", "src/lib/components/Layout/WarningsIndicator.svelte"],
  },
  {
    id: "palette-about",
    rows: ["8.1–8.3 (command palette & About)", "8.6 (Settings dialog)"],
    paths: ["src/lib/components/CommandPalette/", "src/lib/components/About/", "src/lib/components/Settings/"],
  },
  {
    id: "app-persist",
    rows: ["8.4 (quit dialogs)", "8.5 (persistence)"],
    paths: ["src/routes/", "src/lib/stores/settings.svelte.ts"],
  },
  {
    id: "bundle-fonts",
    rows: ["9.1–9.3 (fonts & bundle size)"],
    paths: ["src-tauri/src/commands/typst_export.rs", "src-tauri/tauri.conf.json", "src-tauri/Cargo.toml"],
  },
];

/** The full-pass platform for this release (round-robin over release tags). */
export function rotationPlatform() {
  const platforms = ["Linux", "Windows", "macOS"];
  try {
    const out = execFileSync("git", ["tag", "--list", "v*"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const count = out.split("\n").filter((t) => t.trim()).length;
    return { platform: platforms[count % 3], index: (count % 3) + 1 };
  } catch {
    return { platform: platforms[0], index: 1 };
  }
}

/** Files changed since the last release tag (or empty when git says no). */
export function changedSinceLastTag() {
  try {
    const tag = execFileSync("git", ["describe", "--tags", "--abbrev=0"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const out = execFileSync("git", ["diff", "--name-only", `${tag}..HEAD`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return { tag, files: out.split("\n").filter(Boolean) };
  } catch {
    // Shallow or tagless checkouts (e.g. actions/checkout defaults) —
    // report the scope as unknown rather than pretending "nothing changed".
    return { tag: null, files: [] };
  }
}

/**
 * The release checklist. `changedEntries` are matrix entry ids whose
 * artifact digest moved since `baseline.json`.
 */
export function buildManualPlan({ changedEntries }) {
  const { tag, files } = changedSinceLastTag();
  const rotation = rotationPlatform();
  const areas = RISK_AREAS.map((area) => ({
    ...area,
    changed: area.paths.some((p) => files.some((f) => f.startsWith(p))),
  }));
  const risky = areas.filter((a) => a.changed);

  const lines = [];
  lines.push("# Manual checklist for this release");
  lines.push("");
  lines.push(`Generated by \`run.mjs\`; TEST-PLAN.md holds the steps and what to look for.`);
  lines.push("");
  lines.push(`**Full pass this release: ${rotation.platform}** (rotation ${rotation.index}/3).`);
  lines.push(
    `**Risky change?** Run the full pass on the affected platform(s) regardless of the rotation.`,
  );
  lines.push("");
  lines.push("## Always (every release, every platform)");
  lines.push("");
  for (const [rows, what] of ALWAYS_CORE) lines.push(`- **${rows}** — ${what}`);
  if (changedEntries.length > 0) {
    lines.push("");
    lines.push("Changed artifacts since the baseline:");
    for (const id of changedEntries) lines.push(`- \`${id}\``);
  }
  lines.push("");
  lines.push("## Risk-scoped (changed code)");
  lines.push("");
  if (tag === null) {
    lines.push(
      "Scope unknown — this checkout has no release tag (fetch tags and history for the real list).",
    );
  } else if (risky.length === 0) {
    lines.push(`No risk areas changed since ${tag} — nothing risk-scoped to run.`);
  } else {
    for (const area of risky) {
      lines.push(`- **${area.id}** — ${area.rows.join(", ")}`);
    }
    lines.push("");
    lines.push(`_(since ${tag})_`);
  }
  lines.push("");
  lines.push("## Full pass (rotation platform only)");
  lines.push("");
  lines.push("All rows of TEST-PLAN.md S1–S9 that apply to the platform.");
  lines.push("");
  return lines.join("\n");
}
