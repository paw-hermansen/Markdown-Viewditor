import { describe, it, expect } from "vitest";
import {
  exportPageChromeCss,
  resolveViewerBackground,
  PAGE_PADDING_VERTICAL,
  PAGE_PADDING_HORIZONTAL,
} from "../page-chrome";
import { buildStandaloneHtml } from "../document";
import { buildBundleHtml } from "../exporters/html-bundle";

describe("exportPageChromeCss", () => {
  it("pads the body and drops the padding when printing", () => {
    const css = exportPageChromeCss("");
    expect(css).toContain(
      `body { padding: ${PAGE_PADDING_VERTICAL} ${PAGE_PADDING_HORIZONTAL}; }`,
    );
    // Printing from a browser adds its own page margins; our padding would
    // stack on top and narrow the printed column.
    expect(css).toContain("@media print { body { padding: 0; } }");
  });

  it("keeps the theme background bleeding edge-to-edge", () => {
    const css = exportPageChromeCss("#123456");
    // Background on html/body paints under the body padding, so the color
    // still reaches the window edge while content is inset.
    expect(css).toContain("html, body { height: auto; background: #123456; }");
    // The padding rule must not be swallowed when the background resolves.
    expect(css).toContain(
      `body { padding: ${PAGE_PADDING_VERTICAL} ${PAGE_PADDING_HORIZONTAL}; }`,
    );
  });

  it("omits the background rule when no viewer background resolves", () => {
    const css = exportPageChromeCss("");
    expect(css).not.toContain("background:");
    expect(css).toContain("body { padding:");
  });
});

/**
 * The chrome block only works because it is emitted AFTER the inlined CSS:
 * the inlined `* { margin: 0; padding: 0 }` reset would beat any earlier
 * body padding. Both exporters share the block, so pin both properties in
 * the generated documents.
 */
describe("exported documents share one page chrome", () => {
  const cssText = "body{color:red}";

  async function buildBoth() {
    const standalone = await buildStandaloneHtml("<p>hi</p>", null, "d", {
      cssText,
    });
    const bundle = await buildBundleHtml("<p>hi</p>", null, "d", { cssText });
    return { standalone: standalone.html, bundle: bundle.html };
  }

  it("emits identical chrome in the HTML and HTML-bundle documents", async () => {
    const { standalone, bundle } = await buildBoth();
    const chrome = exportPageChromeCss(resolveViewerBackground());
    expect(chrome).toContain("body { padding:");
    expect(standalone).toContain(chrome);
    expect(bundle).toContain(chrome);
  });

  it("appends the chrome after the inlined CSS", async () => {
    const { standalone, bundle } = await buildBoth();
    for (const doc of [standalone, bundle]) {
      const cssAt = doc.indexOf(cssText);
      const chromeAt = doc.indexOf("body { padding:");
      expect(cssAt).toBeGreaterThan(-1);
      expect(chromeAt).toBeGreaterThan(cssAt);
    }
  });
});
