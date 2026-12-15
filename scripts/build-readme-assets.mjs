#!/usr/bin/env node
/**
 * Build the README's example images in screendumps/examples/ — rendered by
 * the app's own pipeline (the same scripts/docs-export/ Playwright harness
 * `scripts/build-docs.mjs` drives), so the images show exactly what the app
 * produces.
 *
 * Per example the harness renders a small fixture from
 * scripts/readme-assets/ to standalone HTML; the page is then captured at
 * 3x device scale (PNG) or, for diagrams whose SVG is self-contained
 * (Mermaid, SMILES, Vega-Lite), the inline SVG is extracted as vector.
 *
 * Usage:
 *   node scripts/build-readme-assets.mjs        # every example
 *   node scripts/build-readme-assets.mjs math   # just the named outputs
 *
 * Output: screendumps/examples/<name>.png|svg. Requires the Playwright
 * browser: npx playwright install chromium
 */
import fs from "node:fs/promises";
import { createServer } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");
const fixtureDir = path.join(scriptDir, "readme-assets");
const outDir = path.join(repoRoot, "screendumps", "examples");

/** Theme applied unless the example overrides it. */
const DEFAULT_THEME = {
  id: "atom-one-light",
  type: "light",
  cssFile: "src/lib/styles/highlight/atom-one-light.css",
};

/**
 * The examples to build. `format: "svg"` extracts the document's inline SVG
 * when it is self-contained and falls back to a PNG capture otherwise.
 * `scale` is the PNG capture's device-scale factor.
 */
const EXAMPLES = [
  { fixture: "math.md", out: "math", format: "png", scale: 3 },
  { fixture: "chemistry.md", out: "chem", format: "png", scale: 3 },
  { fixture: "mermaid.md", out: "mermaid", format: "svg", scale: 3 },
  { fixture: "smiles.md", out: "smiles", format: "svg", scale: 3 },
  { fixture: "vega-lite.md", out: "vega-lite", format: "svg", scale: 3 },
  { fixture: "layout.md", out: "layout", format: "png", scale: 3 },
  {
    fixture: "theme-pair.md",
    out: "theme-light",
    format: "png",
    scale: 3,
    theme: {
      id: "github-light",
      type: "light",
      cssFile: "src/lib/styles/highlight/github-light.css",
    },
  },
  {
    fixture: "theme-pair.md",
    out: "theme-dark",
    format: "png",
    scale: 3,
    theme: {
      id: "github-dark",
      type: "dark",
      cssFile: "src/lib/styles/highlight/github-dark.css",
    },
  },
];

/**
 * An SVG is usable as a standalone image only when it does not rely on the
 * app's stylesheet (CSS custom properties, imported sheets).
 */
function svgIsSelfContained(svg) {
  return !svg.includes("var(--") && !svg.includes("@import");
}

/**
 * Make the SVG usable as a standalone image: add the XML namespace and pin
 * a percentage width (Mermaid emits `width="100%"`, which has no natural
 * size outside the app's layout) to the viewBox dimensions.
 *
 * All rewrites are confined to the root `<svg …>` opening tag — replacing
 * the first matching attribute anywhere in the document would corrupt the
 * first inner element that carries one (e.g. a node's label rect).
 */
function makeStandaloneSvg(svg) {
  const openMatch = /^<svg[^>]*>/.exec(svg);
  if (!openMatch) return svg;
  let open = openMatch[0];

  if (!open.includes("xmlns=")) {
    open = open.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const vb = /viewBox="([-\d.\s]+)"/.exec(open);
  const percentageWidth = /width="[\d.]+%"/.test(open);
  if (vb && percentageWidth) {
    const [, , w, h] = vb[1].trim().split(/\s+/).map(Number);
    open = open.replace(/width="[^"]*"/, `width="${w}" height="${h}"`);
  }
  return open + svg.slice(openMatch[0].length);
}

async function main() {
  const only = process.argv.slice(2);
  const examples = only.length
    ? EXAMPLES.filter((e) => only.includes(e.out))
    : EXAMPLES;
  if (examples.length === 0) {
    console.error(
      `No matching examples. Known: ${EXAMPLES.map((e) => e.out).join(", ")}`,
    );
    process.exit(1);
  }

  await fs.mkdir(outDir, { recursive: true });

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
    for (const ex of examples) {
      const theme = ex.theme ?? DEFAULT_THEME;
      try {
        const markdown = await fs.readFile(
          path.join(fixtureDir, ex.fixture),
          "utf8",
        );
        const themeCss = await fs.readFile(
          path.join(repoRoot, theme.cssFile),
          "utf8",
        );

        // Render the fixture with the app's pipeline.
        const harness = await browser.newPage();
        let standalone;
        try {
          await harness.goto(baseUrl);
          await harness.waitForFunction(
            () => typeof window.renderDoc === "function",
          );
          const result = await harness.evaluate(
            (payload) => window.renderDoc(payload),
            {
              markdown,
              filePath: path.join(fixtureDir, ex.fixture),
              fileName: `${ex.out}.md`,
              themeId: theme.id,
              themeCss,
              themeType: theme.type,
            },
          );
          for (const w of result.warnings) {
            console.warn(`  [warn] ${ex.out}: ${w}`);
            warnings++;
          }
          standalone = result.html;
        } finally {
          await harness.close();
        }

        // Capture the rendered document at the requested device scale.
        const page = await browser.newPage({
          deviceScaleFactor: ex.scale ?? 3,
        });
        try {
          await page.setContent(standalone, { waitUntil: "load" });
          await page.evaluate(() => document.fonts.ready);
          const content = page.locator("#viewer-content");

          let done = false;
          if (ex.format === "svg") {
            const svg = await content
              .locator("svg")
              .first()
              .evaluate((el) => el.outerHTML);
            if (svg && svgIsSelfContained(svg)) {
              await fs.writeFile(
                path.join(outDir, `${ex.out}.svg`),
                makeStandaloneSvg(svg),
                "utf8",
              );
              console.log(
                `[ok] ${ex.out}.svg (vector, from ${ex.fixture}, ${theme.id})`,
              );
              done = true;
            } else {
              console.warn(
                `  [warn] ${ex.out}: inline SVG is not self-contained — capturing PNG instead`,
              );
            }
          }
          if (!done) {
            await content.screenshot({
              path: path.join(outDir, `${ex.out}.png`),
              scale: "device",
            });
            console.log(
              `[ok] ${ex.out}.png (${ex.scale ?? 3}x, from ${ex.fixture}, ${theme.id})`,
            );
          }
        } finally {
          await page.close();
        }
      } catch (err) {
        failed++;
        console.error(
          `[fail] ${ex.out}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }

  console.log(
    `\n${examples.length} example(s), ${failed} failed, ${warnings} warning(s)`,
  );
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack : String(err));
  process.exit(1);
});
