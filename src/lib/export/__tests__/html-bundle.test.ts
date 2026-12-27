// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

vi.mock("@tauri-apps/plugin-dialog", () => ({
  save: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  extractFonts,
  extractImages,
  buildBundleHtml,
  htmlBundleExporter,
  stripKatexFontFaces,
} from "../exporters/html-bundle";
import { ensureExporters, getExporter } from "../registry.svelte";
import { renderMarkdown } from "$lib/utils/markdown";
import { setPrettyMode } from "$lib/highlight/pretty/mode";

describe("html bundle code rendering", () => {
  afterEach(() => {
    setPrettyMode("off");
  });

  it("keeps prettified Lean spans and {source} fences as source code", async () => {
    setPrettyMode("names+operators");
    const beforeStyles = new Set(document.querySelectorAll("style"));
    try {
      const rendered = await renderMarkdown(
        "```lean4\nx : Nat -> Nat\n```\n\n```mermaid {source}\nflowchart TD\n```",
      );
      const result = await buildBundleHtml(rendered.html, null, "Doc", {
        cssText: "",
      });
      const visible = result.html.replace(/<[^>]+>/g, "");
      expect(result.html).toContain("language-lean4");
      expect(result.html).toContain('<span class="hljs-type">ℕ</span>');
      expect(result.html).toContain("→");
      expect(visible).not.toContain("Nat -> Nat");
      expect(result.html).toContain("language-mermaid");
      expect(visible).toContain("flowchart");
      expect(result.html).not.toContain('<div class="mermaid-block');
      expect(result.html).not.toContain("<svg");
    } finally {
      // renderMarkdown loads extensions that inject stylesheets into the
      // jsdom document; later buildBundleHtml tests rely on cssText.
      for (const style of Array.from(document.querySelectorAll("style"))) {
        if (!beforeStyles.has(style)) style.remove();
      }
    }
  });
});

describe("extractFonts", () => {
  it("extracts same-origin font url() references and rewrites CSS", async () => {
    const fontBytes = new Uint8Array([1, 2, 3, 4]);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map([["content-type", "font/woff2"]]),
      arrayBuffer: async () => fontBytes.buffer,
    })) as unknown as typeof fetch;

    const css =
      '@font-face{src:url(fonts/KaTeX_Main-Regular.woff2) format("woff2")}';
    const result = await extractFonts(css, fetchImpl);

    expect(result.warnings).toEqual([]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].zipPath).toBe("fonts/KaTeX_Main-Regular.woff2");
    expect(result.entries[0].data).toEqual(fontBytes);
    expect(result.css).toContain("url(fonts/KaTeX_Main-Regular.woff2)");
  });

  it("skips absolute URLs", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const css = "@font-face{src:url(https://example.com/font.woff2)}";
    const result = await extractFonts(css, fetchImpl);
    expect(result.entries).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("deduplicates the same font appearing in multiple rules", async () => {
    const fontBytes = new Uint8Array([5, 6]);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map([["content-type", "font/woff2"]]),
      arrayBuffer: async () => fontBytes.buffer,
    })) as unknown as typeof fetch;

    const css =
      "@font-face{src:url(fonts/F.woff2)} @font-face{src:url(fonts/F.woff2)}";
    const result = await extractFonts(css, fetchImpl);
    expect(result.entries).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("records warning on fetch failure", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network error");
    }) as unknown as typeof fetch;

    const css = "@font-face{src:url(fonts/F.woff2)}";
    const result = await extractFonts(css, fetchImpl);
    expect(result.entries).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("could not be extracted");
  });
});

describe("stripKatexFontFaces", () => {
  it("removes @font-face blocks with KaTeX_ font-family", () => {
    const css = `
@font-face {
  font-family: KaTeX_Main;
  src: url(fonts/KaTeX_Main-Regular.woff2);
}
@font-face {
  font-family: MyApp;
  src: url(fonts/app.woff2);
}`;
    const result = stripKatexFontFaces(css);
    expect(result).not.toContain("KaTeX_Main");
    expect(result).toContain("MyApp");
    expect(result).toContain("app.woff2");
  });

  it("removes multiple KaTeX @font-face blocks", () => {
    const css =
      "@font-face{font-family:KaTeX_AMS;src:url(a.woff2)}" +
      "@font-face{font-family:KaTeX_Fraktur;src:url(b.woff2)}" +
      "@font-face{font-family:App;src:url(c.woff2)}";
    const result = stripKatexFontFaces(css);
    expect(result).not.toContain("KaTeX_");
    expect(result).toContain("App");
  });

  it("returns CSS unchanged when no KaTeX blocks present", () => {
    const css = "@font-face{font-family:App;src:url(app.woff2)}";
    const result = stripKatexFontFaces(css);
    expect(result).toBe(css);
  });

  it("handles empty CSS", () => {
    expect(stripKatexFontFaces("")).toBe("");
  });
});

describe("extractImages", () => {
  it("extracts localimg:// images and rewrites src to images/", async () => {
    const imgBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const base64 = btoa(String.fromCharCode(...imgBytes));
    const invokeImpl = vi.fn(async (cmd: string) => {
      if (cmd === "read_file_as_base64") return base64;
      throw new Error(`Unexpected: ${cmd}`);
    });

    const html = '<img src="localimg://localhost/%2Ftmp%2Fphoto.png" alt="x">';
    const result = await extractImages(html, invokeImpl);

    expect(result.warnings).toEqual([]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].zipPath).toBe("images/photo.png");
    expect(result.entries[0].data).toEqual(imgBytes);
    expect(result.html).toContain('src="images/photo.png"');
    expect(result.html).not.toContain("localimg://");
  });

  it("handles filename collisions with counter suffix", async () => {
    const imgBytes = new Uint8Array([1, 2]);
    const base64 = btoa(String.fromCharCode(...imgBytes));
    const invokeImpl = vi.fn(async () => base64);

    const html =
      '<img src="localimg://localhost/%2Fa%2Flogo.png">' +
      '<img src="localimg://localhost/%2Fb%2Flogo.png">';
    const result = await extractImages(html, invokeImpl);

    expect(result.entries).toHaveLength(2);
    const paths = result.entries.map((e) => e.zipPath);
    expect(paths).toContain("images/logo.png");
    expect(paths).toContain("images/logo-1.png");
  });

  it("leaves non-local image URLs untouched", async () => {
    const invokeImpl = vi.fn();
    const html = '<img src="https://example.com/photo.jpg" alt="x">';
    const result = await extractImages(html, invokeImpl);
    expect(result.entries).toEqual([]);
    expect(result.html).toBe(html);
  });

  it("records warning and preserves src on read failure", async () => {
    const invokeImpl = vi.fn(async () => {
      throw new Error("read failed");
    });
    const html = '<img src="localimg://localhost/%2Fbad%2Fimg.png" alt="x">';
    const result = await extractImages(html, invokeImpl);
    expect(result.entries).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("could not be extracted");
    expect(result.html).toContain("localimg://");
  });
});

describe("buildBundleHtml", () => {
  it("produces HTML with relative font and image paths", async () => {
    const fontBytes = new Uint8Array([10, 20]);
    const imgBytes = new Uint8Array([30, 40]);
    const imgBase64 = btoa(String.fromCharCode(...imgBytes));

    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map([["content-type", "font/woff2"]]),
      arrayBuffer: async () => fontBytes.buffer,
    })) as unknown as typeof fetch;

    const invokeImpl = vi.fn(async (cmd: string) => {
      if (cmd === "read_file_as_base64") return imgBase64;
      throw new Error(`Unexpected: ${cmd}`);
    });

    const htmlBody =
      '<p>Hi</p><img src="localimg://localhost/%2Fimg%2Fpic.png" alt="x">';
    const result = await buildBundleHtml(htmlBody, null, "doc", {
      cssText: "@font-face{src:url(fonts/F.woff2)}",
      fetchImpl,
      invokeImpl,
    });

    expect(result.warnings).toEqual([]);
    expect(result.html).toContain("<!DOCTYPE html>");
    expect(result.html).toContain('<html lang="en" data-theme="light">');
    expect(result.html).toContain("<title>doc</title>");
    expect(result.html).toContain('src="images/pic.png"');
    expect(result.html).toContain("url(fonts/F.woff2)");
    expect(result.fontEntries).toHaveLength(1);
    expect(result.imageEntries).toHaveLength(1);
  });

  it("does not prettify lean4 {source} in the HTML bundle", async () => {
    setPrettyMode("names+operators");
    const rendered = await renderMarkdown(
      "```lean4 {source}\nx : Nat -> Nat\n```",
    );
    const result = await buildBundleHtml(rendered.html, null, "Doc", {
      cssText: "",
    });
    expect(result.html).toContain("language-lean4");
    expect(result.html).toContain("Nat");
    expect(result.html).toContain("-&gt;");
    expect(result.html).not.toContain("ℕ");
    expect(result.html).not.toContain("→");
  });

  it("keeps code classes, language attrs, spans and entities in the bundle", async () => {
    const rendered = await renderMarkdown(
      '```html\n<div class="x">&amp;</div>\n```',
    );
    const result = await buildBundleHtml(rendered.html, null, "Doc", {
      cssText: "",
    });
    expect(result.html).toContain('class="hljs language-html"');
    expect(result.html).toContain('<span class="hljs-tag">');
    expect(result.html).toContain('&lt;<span class="hljs-name">div</span>');
    expect(result.html).toContain("&amp;amp;");
    expect(result.html).not.toContain("&amp;lt;");
  });

  it("extracts the Viewditor Symbols TTF into the bundle", async () => {
    const fontBytes = new Uint8Array([7, 8, 9]);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map([["content-type", "font/ttf"]]),
      arrayBuffer: async () => fontBytes.buffer,
    })) as unknown as typeof fetch;
    const css =
      '@font-face{font-family:"Viewditor Symbols";src:url(fonts/ViewditorSymbols.ttf) format("truetype")}';
    const result = await buildBundleHtml("<p>x</p>", null, "d", {
      cssText: css,
      fetchImpl,
    });
    expect(result.warnings).toEqual([]);
    expect(result.fontEntries).toHaveLength(1);
    expect(result.fontEntries[0].zipPath).toBe("fonts/ViewditorSymbols.ttf");
    expect(result.fontEntries[0].mime).toBe("font/ttf");
    expect(result.html).toContain("url(fonts/ViewditorSymbols.ttf)");
  });

  it("mirrors alt text into a title tooltip on exported images", async () => {
    const htmlBody =
      '<img src="https://example.com/photo.jpg" alt="a photo">' +
      '<img src="https://example.com/other.jpg" alt="">';
    const result = await buildBundleHtml(htmlBody, null, "doc", {
      cssText: "",
    });
    expect(result.html).toContain('alt="a photo" title="a photo"');
    // Empty alt gets no title, matching the standalone HTML export.
    expect(result.html).not.toContain('alt="" title');
  });

  it("derives <title> from frontmatter.name", async () => {
    const result = await buildBundleHtml(
      "<p>x</p>",
      { name: "My Skill" },
      "f",
      { cssText: "" },
    );
    expect(result.html).toContain("<title>My Skill</title>");
  });

  it("derives <title> from frontmatter.title when name is absent", async () => {
    const result = await buildBundleHtml(
      "<p>x</p>",
      { title: "Doc Title" },
      "f",
      { cssText: "" },
    );
    expect(result.html).toContain("<title>Doc Title</title>");
  });

  it("strips the extension from the file-name <title> fallback", async () => {
    const result = await buildBundleHtml("<p>x</p>", null, "Rendering-All.md", {
      cssText: "",
    });
    expect(result.html).toContain("<title>Rendering-All</title>");
    expect(result.html).not.toContain("<title>Rendering-All.md");
  });

  it("escapes the title", async () => {
    const result = await buildBundleHtml(
      "<p>x</p>",
      null,
      "<script>x</script>",
      {
        cssText: "",
      },
    );
    expect(result.html).toContain("&lt;script&gt;");
    expect(result.html).not.toContain("<title><script>");
  });

  it("wraps the body in a .viewer-content container", async () => {
    const result = await buildBundleHtml("<p>hi</p>", null, "d", {
      cssText: "",
    });
    expect(result.html).toContain('class="viewer-content"');
    expect(result.html).toContain('id="viewer-content"');
  });

  it("pads the page and resets the padding for browser printing", async () => {
    const result = await buildBundleHtml("<p>hi</p>", null, "d", {
      cssText: "",
    });
    expect(result.html).toContain("body { padding: 32px 16px; }");
    expect(result.html).toContain("@media print { body { padding: 0; } }");
  });

  it("emits data-theme='light' when themeType is 'light'", async () => {
    const result = await buildBundleHtml("<p>x</p>", null, "d", {
      cssText: "",
      themeType: "light",
    });
    expect(result.html).toContain('<html lang="en" data-theme="light">');
  });

  it("emits data-theme='dark' when themeType is 'dark'", async () => {
    const result = await buildBundleHtml("<p>x</p>", null, "d", {
      cssText: "",
      themeType: "dark",
    });
    expect(result.html).toContain('<html lang="en" data-theme="dark">');
  });

  it("defaults themeType to 'light' when not provided", async () => {
    const result = await buildBundleHtml("<p>x</p>", null, "d", {
      cssText: "",
    });
    expect(result.html).toContain('data-theme="light"');
    expect(result.html).not.toContain('data-theme="dark"');
  });

  it("strips KaTeX fonts when document has no math", async () => {
    const appFontBytes = new Uint8Array([1, 2]);
    const katexFontBytes = new Uint8Array([3, 4]);
    const fetchImpl = vi.fn(async (href: string) => ({
      ok: true,
      status: 200,
      headers: new Map([
        [
          "content-type",
          (href as string).includes("KaTeX") ? "font/woff2" : "font/woff2",
        ],
      ]),
      arrayBuffer: async () =>
        (href as string).includes("KaTeX")
          ? katexFontBytes.buffer
          : appFontBytes.buffer,
    })) as unknown as typeof fetch;

    const css =
      "@font-face{font-family:KaTeX_Main;src:url(fonts/KaTeX_Main-Regular.woff2)}" +
      "@font-face{font-family:AppFont;src:url(fonts/app.woff2)}";
    const result = await buildBundleHtml("<p>no math here</p>", null, "d", {
      cssText: css,
      fetchImpl,
    });

    expect(result.fontEntries).toHaveLength(1);
    expect(result.fontEntries[0].zipPath).toBe("fonts/app.woff2");
    expect(result.html).not.toContain("KaTeX_Main");
    expect(result.html).toContain("AppFont");
  });

  it("includes KaTeX fonts when document has math", async () => {
    const fontBytes = new Uint8Array([5, 6]);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map([["content-type", "font/woff2"]]),
      arrayBuffer: async () => fontBytes.buffer,
    })) as unknown as typeof fetch;

    const css =
      "@font-face{font-family:KaTeX_Main;src:url(fonts/KaTeX_Main-Regular.woff2)}" +
      "@font-face{font-family:AppFont;src:url(fonts/app.woff2)}";
    const htmlWithMath =
      '<p>Math: <span class="katex"><span>x</span></span></p>';
    const result = await buildBundleHtml(htmlWithMath, null, "d", {
      cssText: css,
      fetchImpl,
    });

    expect(result.fontEntries).toHaveLength(2);
    const paths = result.fontEntries.map((e) => e.zipPath);
    expect(paths).toContain("fonts/KaTeX_Main-Regular.woff2");
    expect(paths).toContain("fonts/app.woff2");
  });
});

describe("htmlBundleExporter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("is registered by ensureExporters", async () => {
    await ensureExporters();
    const exporter = getExporter("html-bundle");
    expect(exporter).toBeDefined();
    expect(exporter!.label).toBe("Export as HTML Bundle");
    expect(exporter!.dialogTitle).toBe("Export HTML Bundle");
    expect(exporter!.filter.extensions).toContain("zip");
  });

  it("shows save dialog and writes a zip via write_file_binary", async () => {
    vi.mocked(save).mockResolvedValue("/tmp/out.zip");
    vi.mocked(invoke).mockResolvedValue(undefined);

    const result = await htmlBundleExporter.export({
      markdown: "# Hi",
      html: "<h1>Hi</h1>",
      frontmatter: null,
      fileName: "doc",
      tokens: [],
    });

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [{ name: "ZIP Archive", extensions: ["zip"] }],
      }),
    );
    expect(invoke).toHaveBeenCalledWith("write_file_binary", {
      path: "/tmp/out.zip",
      content: expect.any(String), // base64 payload
    });
    expect(result.savedPath).toBe("/tmp/out.zip");
  });

  it("returns without writing when save dialog is cancelled", async () => {
    vi.mocked(save).mockResolvedValue(null);
    const result = await htmlBundleExporter.export({
      markdown: "",
      html: "",
      frontmatter: null,
      fileName: "d",
      tokens: [],
    });
    expect(result.savedPath).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("extractImages: SVG <image> hrefs (vega image marks)", () => {
  it("extracts localimg hrefs on SVG image elements and rewrites to images/", async () => {
    const html =
      '<svg><image href="localimg://localhost/%2Ftmp%2Fpic.png"></image></svg>';
    const invokeImpl = vi.fn(async (cmd: string) =>
      cmd === "read_file_as_base64" ? "QUJD" : undefined,
    );
    const { entries, html: out } = await extractImages(
      html,
      invokeImpl as never,
    );
    expect(entries.length).toBe(1);
    expect(out).not.toContain("localimg://");
    expect(out).toContain("images/");
  });
});
