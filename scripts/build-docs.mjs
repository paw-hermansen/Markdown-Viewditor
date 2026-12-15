#!/usr/bin/env node
/**
 * Build standalone HTML versions of the docs markdown files — the same
 * output as "Export as HTML" in the app (it drives the app's own render +
 * export pipeline through the Playwright harness in scripts/docs-export/).
 *
 * Usage:
 *   node scripts/build-docs.mjs                    # every docs/ markdown file
 *   node scripts/build-docs.mjs docs/Mermaid.md    # just the named files
 *
 * Output: Foo.html next to each Foo.md. Requires the Playwright browser:
 *   npx playwright install chromium
 *
 * Theme policy: every document renders with the same light theme
 * (atom-one-light — the theme the published docs were exported with),
 * except the per-file overrides in THEME_OVERRIDES below.
 */
import fs from "node:fs/promises";
import { createServer } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");

/** Theme applied to every document unless overridden. */
const DEFAULT_THEME = {
  id: "atom-one-light",
  type: "light",
  cssFile: "src/lib/styles/highlight/atom-one-light.css",
};

/** Per-document theme overrides (path relative to the repo root). */
const THEME_OVERRIDES = {
  "docs/Examples/Diners-in-the-usa.md": {
    id: "theme-bubblegum",
    type: "light",
    cssFile: "docs/themes/theme-bubblegum.css",
  },
  // The seasonal essays each render with its matching example theme.
  "docs/Examples/Winter-Essay.md": {
    id: "winter",
    type: "light",
    cssFile: "docs/themes/Winter.css",
  },
  "docs/Examples/Spring-Essay.md": {
    id: "spring",
    type: "light",
    cssFile: "docs/themes/Spring.css",
  },
  "docs/Examples/Summer-Essay.md": {
    id: "summer",
    type: "light",
    cssFile: "docs/themes/Summer.css",
  },
  "docs/Examples/Fall-Essay.md": {
    id: "fall",
    type: "dark",
    cssFile: "docs/themes/Fall.css",
  },
};

/** All docs markdown files, recursively, excluding *.md.bak. */
async function collectMarkdownFiles(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectMarkdownFiles(full)));
    } else if (entry.name.endsWith(".md")) {
      out.push(full);
    }
  }
  return out.sort();
}

function themeFor(relPath) {
  return THEME_OVERRIDES[relPath] ?? DEFAULT_THEME;
}

async function main() {
  const args = process.argv.slice(2);
  const files =
    args.length > 0
      ? args.map((f) => path.resolve(repoRoot, f))
      : await collectMarkdownFiles(path.join(repoRoot, "docs"));
  if (files.length === 0) {
    console.error("No markdown files to build.");
    process.exit(1);
  }

  // Theme CSS is read once per theme.
  const themeCssCache = new Map();
  async function themeCss(theme) {
    if (!themeCssCache.has(theme.cssFile)) {
      const css = await fs.readFile(path.join(repoRoot, theme.cssFile), "utf8");
      themeCssCache.set(theme.cssFile, css);
    }
    return themeCssCache.get(theme.cssFile);
  }

  const server = await createServer({
    configFile: path.join(scriptDir, "docs-export", "vite.config.ts"),
  });
  await server.listen();
  const baseUrl = server.resolvedUrls?.local[0];
  if (!baseUrl) {
    console.error("Could not determine the harness dev-server URL.");
    await server.close();
    process.exit(1);
  }

  let browser;
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch();
  } catch (err) {
    console.error(
      "Playwright (chromium) is not available. Install it with:\n" +
        "  npm install\n" +
        "  npx playwright install chromium",
    );
    console.error(err instanceof Error ? err.message : String(err));
    await server.close();
    process.exit(1);
  }

  let failed = 0;
  let warnings = 0;
  try {
    for (const file of files) {
      const rel = path.relative(repoRoot, file);
      const outFile = file.replace(/\.md$/, ".html");
      try {
        const markdown = await fs.readFile(file, "utf8");
        const theme = themeFor(rel.split(path.sep).join("/"));

        const page = await browser.newPage();
        try {
          page.on("pageerror", (err) =>
            console.error(`  [harness] ${rel}: ${err.message}`),
          );
          await page.goto(baseUrl);
          await page.waitForFunction(
            () => typeof window.renderDoc === "function",
          );
          const result = await page.evaluate(
            (payload) => window.renderDoc(payload),
            {
              markdown,
              filePath: file,
              fileName: path.basename(file),
              themeId: theme.id,
              themeCss: await themeCss(theme),
              themeType: theme.type,
            },
          );
          await fs.writeFile(outFile, result.html, "utf8");
          for (const w of result.warnings) {
            console.warn(`  [warn] ${rel}: ${w}`);
            warnings++;
          }
          console.log(`[ok] ${rel} -> ${path.relative(repoRoot, outFile)}`);
        } finally {
          await page.close();
        }
      } catch (err) {
        failed++;
        console.error(
          `[fail] ${rel}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }

  console.log(
    `\n${files.length} file(s), ${failed} failed, ${warnings} warning(s)`,
  );
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack : String(err));
  process.exit(1);
});
