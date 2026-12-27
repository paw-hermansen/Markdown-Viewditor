import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCoreMock } = await import("../../../test/mocks/tauri-core");
  return tauriCoreMock();
});

import { buildStandaloneHtml } from "../document";
import { renderMarkdown } from "$lib/utils/markdown";
import { setPrettyMode } from "$lib/highlight/pretty/mode";

describe("buildStandaloneHtml", () => {
  beforeEach(() => {
    // jsdom-less test: document.styleSheets is unavailable; the builder
    // falls back to the cssText option.
  });

  afterEach(() => {
    setPrettyMode("off");
  });

  it("exports prettified Lean code and {source} fences as code", async () => {
    setPrettyMode("names+operators");
    const markdown =
      "```lean4\nx : Nat -> Nat\n```\n\n```mermaid {source}\nflowchart TD\n```";
    const rendered = await renderMarkdown(markdown);
    const { html } = await buildStandaloneHtml(rendered.html, null, "Doc", {
      cssText: "",
    });
    const visible = html.replace(/<[^>]+>/g, "");
    expect(html).toContain("language-lean4");
    expect(html).toContain('<span class="hljs-type">ℕ</span>');
    expect(html).toContain("→");
    expect(visible).not.toContain("Nat -> Nat");
    // Source-only fence stays source code, not a rendered diagram.
    expect(html).toContain("language-mermaid");
    expect(visible).toContain("flowchart");
    expect(html).not.toContain("mermaid-block");
  });

  it("produces a doctype, <title>, and an inlined <style>", async () => {
    const { html, warnings } = await buildStandaloneHtml(
      "<h1>Hello</h1>",
      null,
      "Doc",
      { cssText: "body{color:red}" },
    );
    expect(warnings).toEqual([]);
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain('<html lang="en" data-theme="light">');
    expect(html).toContain("<title>Doc</title>");
    expect(html).toContain("<style>");
    expect(html).toContain("body{color:red}");
    expect(html).toContain("<h1>Hello</h1>");
  });

  it("derives <title> from frontmatter.name", async () => {
    const { html } = await buildStandaloneHtml(
      "<p>x</p>",
      { name: "My Skill" },
      "file",
      {
        cssText: "",
      },
    );
    expect(html).toContain("<title>My Skill</title>");
  });

  it("derives <title> from frontmatter.title when name is absent", async () => {
    const { html } = await buildStandaloneHtml(
      "<p>x</p>",
      { title: "Doc Title" },
      "file",
      {
        cssText: "",
      },
    );
    expect(html).toContain("<title>Doc Title</title>");
  });

  it("strips the extension from the file-name <title> fallback", async () => {
    const { html } = await buildStandaloneHtml(
      "<p>x</p>",
      null,
      "Rendering-All.md",
      {
        cssText: "",
      },
    );
    expect(html).toContain("<title>Rendering-All</title>");
    expect(html).not.toContain("<title>Rendering-All.md");
  });

  it("escapes the title", async () => {
    const { html } = await buildStandaloneHtml(
      "<p>x</p>",
      null,
      "<script>x</script>",
      {
        cssText: "",
      },
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<title><script>");
  });

  it("does not prettify lean4 {source} in exported HTML", async () => {
    setPrettyMode("names+operators");
    const rendered = await renderMarkdown(
      "```lean4 {source}\nx : Nat -> Nat\n```",
    );
    const { html } = await buildStandaloneHtml(rendered.html, null, "Doc", {
      cssText: "",
    });
    expect(html).toContain("language-lean4");
    expect(html).toContain("Nat");
    expect(html).toContain("-&gt;");
    expect(html).not.toContain("ℕ");
    expect(html).not.toContain("→");
  });

  it("preserves code block classes, language attrs, highlight spans and entities", async () => {
    const rendered = await renderMarkdown(
      '```html\n<div class="x">&amp;</div>\n```',
    );
    const { html } = await buildStandaloneHtml(rendered.html, null, "Doc", {
      cssText: "",
    });
    expect(html).toContain('class="hljs language-html"');
    expect(html).toContain('<span class="hljs-tag">');
    expect(html).toContain('&lt;<span class="hljs-name">div</span>');
    expect(html).toContain("&amp;amp;");
    expect(html).not.toContain("&amp;lt;");
  });

  it("inlines the Viewditor Symbols TTF into standalone HTML", async () => {
    const fontBytes = new Uint8Array([1, 2, 3, 4]);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map([["content-type", "font/ttf"]]),
      arrayBuffer: async () => fontBytes.buffer,
    })) as unknown as typeof fetch;
    const cssText =
      '@font-face{font-family:"Viewditor Symbols";src:url(/assets/ViewditorSymbols.ttf) format("truetype")}';
    const { html, warnings } = await buildStandaloneHtml(
      "<p>x</p>",
      null,
      "d",
      { cssText, fetchImpl },
    );
    expect(warnings).toEqual([]);
    expect(html).toContain('font-family:"Viewditor Symbols"');
    expect(html).toContain("data:font/ttf;base64,");
    expect(html).not.toContain("ViewditorSymbols.ttf");
  });

  it("inlines url() font assets from the collected CSS", async () => {
    const cssText = '@font-face{src:url(fonts/F.woff2) format("woff2")}';
    const fontBytes = new Uint8Array([1, 2, 3, 4]);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map([["content-type", "font/woff2"]]),
      arrayBuffer: async () => fontBytes.buffer,
    })) as unknown as typeof fetch;
    const { html, warnings } = await buildStandaloneHtml(
      "<p>x</p>",
      null,
      "d",
      {
        cssText,
        fetchImpl,
      },
    );
    expect(warnings).toEqual([]);
    expect(html).toContain("data:font/woff2;base64,");
    expect(html).not.toContain("fonts/F.woff2");
  });

  it("inlines localimg image srcs via invokeImpl", async () => {
    const filePath = "/img.png";
    const encodedPath = encodeURIComponent(filePath);
    const htmlBody = `<img src="localimg://localhost/${encodedPath}" alt="x">`;
    const base64 = "iVBORw0=";
    const invokeImpl = vi.fn(async (cmd: string) => {
      if (cmd === "read_file_as_base64") return base64;
      throw new Error(`Unexpected: ${cmd}`);
    }) as unknown as (
      cmd: string,
      args?: Record<string, unknown>,
    ) => Promise<unknown>;
    const { html, warnings } = await buildStandaloneHtml(htmlBody, null, "d", {
      cssText: "",
      invokeImpl,
    });
    expect(warnings).toEqual([]);
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toContain("localimg://");
    expect(invokeImpl).toHaveBeenCalledWith("read_file_as_base64", {
      path: filePath,
    });
  });

  it("mirrors alt text into a title tooltip on exported images", async () => {
    const htmlBody =
      '<img src="https://example.com/a.png" alt="a flower">' +
      '<img src="https://example.com/b.png" alt="">' +
      '<img src="https://example.com/c.png" alt="c" title="custom">';
    const { html } = await buildStandaloneHtml(htmlBody, null, "d", {
      cssText: "",
    });
    expect(html).toContain('alt="a flower" title="a flower"');
    expect(html).toContain('alt="c" title="custom"');
    // Empty alt gets no title: the viewer's src fallback would be a huge
    // inlined data URI here.
    expect(html).not.toContain('alt="" title');
    // The pre-existing title is not duplicated.
    expect(html.match(/title="custom"/g)).toHaveLength(1);
  });

  it("wraps the body in a .viewer-content container", async () => {
    const { html } = await buildStandaloneHtml("<p>hi</p>", null, "d", {
      cssText: "",
    });
    expect(html).toContain('class="viewer-content"');
    expect(html).toContain('id="viewer-content"');
  });

  it("pads the page and resets the padding for browser printing", async () => {
    const { html } = await buildStandaloneHtml("<p>hi</p>", null, "d", {
      cssText: "",
    });
    expect(html).toContain("body { padding: 32px 16px; }");
    expect(html).toContain("@media print { body { padding: 0; } }");
  });

  it("emits data-theme='light' when themeType is 'light'", async () => {
    const { html } = await buildStandaloneHtml("<p>x</p>", null, "d", {
      cssText: "",
      themeType: "light",
    });
    expect(html).toContain('<html lang="en" data-theme="light">');
  });

  it("emits data-theme='dark' when themeType is 'dark'", async () => {
    const { html } = await buildStandaloneHtml("<p>x</p>", null, "d", {
      cssText: "",
      themeType: "dark",
    });
    expect(html).toContain('<html lang="en" data-theme="dark">');
  });

  it("defaults themeType to 'light' when not provided", async () => {
    const { html } = await buildStandaloneHtml("<p>x</p>", null, "d", {
      cssText: "",
    });
    expect(html).toContain('data-theme="light"');
    expect(html).not.toContain('data-theme="dark"');
  });
});
