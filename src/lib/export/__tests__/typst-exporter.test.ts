// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";
import { base64ToBytes } from "$lib/utils/base64";

interface CompileArgs {
  main: string;
  files: [string, string][];
  savePath: string;
}

const mocks = vi.hoisted(() => ({
  invoke: vi.fn<
    (cmd: string, args?: Record<string, unknown>) => Promise<string[]>
  >(async () => []),
  save: vi.fn<() => Promise<string | null>>(async () => "/tmp/out.pdf"),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: mocks.save }));
vi.mock("$lib/stores/file.svelte", () => ({
  fileState: { currentFile: null },
}));
vi.mock("../math-render", () => ({
  renderMathToPng: vi.fn(),
  warmMathRasterCache: vi.fn(async () => undefined),
}));
vi.mock("highlight.js", () => ({
  default: { highlight: vi.fn(), highlightAuto: vi.fn() },
}));
// vitest's CSS transform returns empty for `*.css?raw` — mock the neutral
// theme fixture (see typst-theme.test.ts).
vi.mock("$lib/styles/highlight/printer-friendly.css?raw", () => ({
  default: "#viewer-content { background: #ffffff; color: #1f2328; }",
}));

import {
  compileTypstPdfToPath,
  exportTypstPdf,
  typstPdfExporter,
} from "../exporters/typst-pdf";
import { PRINT_OPTION_IDS } from "../pdf-options";
import { fileState } from "$lib/stores/file.svelte";
import { OPTION_SETTING } from "../option-settings";
import {
  TYPST_PDF_OPTION_ID,
  TYPST_PDF_STYLE_OPTION_ID,
  TYPST_PDF_HEADER_FOOTER_OPTION_ID,
  PRINT_STYLE_OPTION_ID,
  PRINT_FRONTMATTER_OPTION_ID,
  PRINT_HEADER_FOOTER_OPTION_ID,
} from "../option-ids";
import type { ExportContext } from "../types";

const md = new MarkdownIt({ html: true });

function invokeArgs(callIndex: number): CompileArgs {
  return mocks.invoke.mock.calls[callIndex][1] as unknown as CompileArgs;
}

function ctxFor(
  markdown: string,
  extra: Partial<ExportContext> = {},
): ExportContext {
  return {
    markdown,
    html: "",
    frontmatter: { title: "Doc", author: "Ann" },
    fileName: "test",
    tokens: md.parse(markdown, {}),
    ...extra,
  };
}

beforeEach(() => {
  mocks.invoke.mockClear();
  mocks.save.mockClear();
  mocks.invoke.mockResolvedValue([]);
  mocks.save.mockResolvedValue("/tmp/out.pdf");
});

describe("exportTypstPdf", () => {
  it("compiles the document and writes it to the chosen path", async () => {
    const result = await exportTypstPdf(ctxFor("# T\n\nHello"));
    expect(result.savedPath).toBe("/tmp/out.pdf");
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: "test.pdf",
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      }),
    );
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke.mock.calls[0][0]).toBe("compile_typst_pdf");
    const args = invokeArgs(0);
    expect(args.savePath).toBe("/tmp/out.pdf");
    expect(args.files).toEqual([]);
    expect(args.main).toContain('#set document(title: "Doc", author: "Ann")');
    // Page numbers are the default furniture ("pages" mode).
    expect(args.main).toContain(
      '#set page(paper: "a4", margin: (x: 10mm, top: 10mm, bottom: 16mm)',
    );
    expect(args.main).toContain("footer: context align(center");
    expect(args.main).toContain('= #"T" <t>');
    expect(args.main).toContain('#"Hello"');
  });

  it("suggests the document name in the document's folder", async () => {
    // Regression: the suggested name must be `my notes.pdf` in
    // `/home/u/docs/` — not the folder name glued onto the file name.
    fileState.currentFile = "/home/u/docs/my notes.md";
    try {
      await exportTypstPdf(ctxFor("# T", { fileName: "my notes.md" }));
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          defaultPath: "/home/u/docs/my notes.pdf",
        }),
      );
    } finally {
      fileState.currentFile = null;
    }
  });

  it("strips the file extension from the document title fallback", async () => {
    await exportTypstPdf(
      ctxFor("body", { frontmatter: null, fileName: "Rendering-All.md" }),
    );
    const main = invokeArgs(0).main;
    expect(main).toContain('#set document(title: "Rendering-All")');
    expect(main).not.toContain("Rendering-All.md");
  });

  it("does not compile when the save dialog is cancelled", async () => {
    mocks.save.mockResolvedValue(null);
    const result = await exportTypstPdf(ctxFor("Hello"));
    expect(result.savedPath).toBeUndefined();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("passes image assets as virtual files and returns compiler warnings", async () => {
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
    mocks.invoke.mockResolvedValue(["w1"]);
    const result = await exportTypstPdf(ctxFor(`![x](${png})`));
    const args = invokeArgs(0);
    expect(args.files).toHaveLength(1);
    expect(args.files[0][0]).toBe("image0.png");
    // Assets cross IPC as base64 strings (the payload decode lives
    // Rust-side; assert the exact shape).
    expect(typeof args.files[0][1]).toBe("string");
    expect([...base64ToBytes(args.files[0][1]).slice(0, 4)]).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);
    expect(result.warnings).toContain("w1");
  });

  it("honors the frontmatter-card toggle", async () => {
    const on = await exportTypstPdf(ctxFor("body"));
    expect(invokeArgs(mocks.invoke.mock.calls.length - 1).main).toContain(
      "radius: 6pt",
    ); // card chrome

    await exportTypstPdf(
      ctxFor("body", { options: { [TYPST_PDF_OPTION_ID]: false } }),
    );
    expect(invokeArgs(mocks.invoke.mock.calls.length - 1).main).not.toContain(
      "radius: 6pt",
    );
    expect(on.savedPath).toBe("/tmp/out.pdf");
  });

  it("declares its own option id mapped to the shared setting", () => {
    expect(OPTION_SETTING[TYPST_PDF_OPTION_ID]).toBeDefined();
    const ids = typstPdfExporter.optionGroups?.(ctxFor("x")) ?? [];
    expect(ids[0].options[0].id).toBe(TYPST_PDF_OPTION_ID);
    expect(typstPdfExporter.id).toBe("typst-pdf");
    expect(typstPdfExporter.dialogTitle).toBe("Export PDF");
    expect(typstPdfExporter.themeKind).toBe("viewer");
    expect(typstPdfExporter.darkBackgroundAware).toBe(true);
  });
});

describe("PDF output style (dark-background ink guard)", () => {
  /** Mount the viewer root + a live theme stylesheet (utils/theme-css.ts). */
  function mountViewerWithTheme(bg: string, ink: string) {
    const style = document.createElement("style");
    style.id = "hljs-theme";
    style.textContent = `#viewer-content { background-color: ${bg}; color: ${ink}; }`;
    document.head.appendChild(style);
    const viewer = document.createElement("div");
    viewer.id = "viewer-content";
    document.body.appendChild(viewer);
  }

  function lastMain(): string {
    return invokeArgs(mocks.invoke.mock.calls.length - 1).main;
  }

  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("defaults to the neutral style when the page background is dark", async () => {
    mountViewerWithTheme("rgb(13, 17, 23)", "rgb(201, 209, 217)");
    await exportTypstPdf(ctxFor("body"));
    expect(lastMain()).toContain("fill: rgb(255, 255, 255)");
    expect(lastMain()).toContain("fill: rgb(31, 35, 40)"); // neutral ink
    // The live theme is intact after the neutral sample.
    expect(document.getElementById("hljs-theme")).not.toBeNull();
  });

  it("keeps the full theme with style=theme on dark backgrounds", async () => {
    mountViewerWithTheme("rgb(13, 17, 23)", "rgb(201, 209, 217)");
    await exportTypstPdf(
      ctxFor("body", { options: { [TYPST_PDF_STYLE_OPTION_ID]: "theme" } }),
    );
    expect(lastMain()).toContain("fill: rgb(13, 17, 23)");
    expect(lastMain()).toContain("fill: rgb(201, 209, 217)");
  });

  it("keeps light themes as-is under the default policy", async () => {
    mountViewerWithTheme("rgb(246, 248, 250)", "rgb(31, 35, 40)");
    await exportTypstPdf(ctxFor("body"));
    expect(lastMain()).toContain("fill: rgb(246, 248, 250)");
  });

  it("neutral-always neutralizes light themes too", async () => {
    mountViewerWithTheme("rgb(246, 248, 250)", "rgb(31, 35, 40)");
    await exportTypstPdf(
      ctxFor("body", {
        options: { [TYPST_PDF_STYLE_OPTION_ID]: "neutral-always" },
      }),
    );
    expect(lastMain()).toContain("fill: rgb(255, 255, 255)");
  });

  it("falls back to the default policy on unknown style values", async () => {
    mountViewerWithTheme("rgb(13, 17, 23)", "rgb(201, 209, 217)");
    await exportTypstPdf(
      ctxFor("body", { options: { [TYPST_PDF_STYLE_OPTION_ID]: "bogus" } }),
    );
    // "neutral-dark" semantics: dark → neutral.
    expect(lastMain()).toContain("fill: rgb(255, 255, 255)");
  });

  it("declares the style option with the three documented choices", () => {
    const groups = typstPdfExporter.optionGroups?.(ctxFor("x")) ?? [];
    const styleGroup = groups.find((g) => g.id === "style");
    expect(styleGroup?.options[0].id).toBe(TYPST_PDF_STYLE_OPTION_ID);
    expect(styleGroup?.options[0].choices?.map((c) => c.value)).toEqual([
      "theme",
      "neutral-dark",
      "neutral-always",
    ]);
  });
});

describe("PDF header/footer furniture", () => {
  function lastMain(): string {
    return invokeArgs(mocks.invoke.mock.calls.length - 1).main;
  }

  it("renders page numbers in the footer by default", async () => {
    await exportTypstPdf(ctxFor("body"));
    const main = lastMain();
    expect(main).toContain("footer: context align(center");
    expect(main).toContain("#counter(page).final().first()");
    expect(main).not.toContain("header: context grid");
  });

  it("emits a bare page when the mode is none", async () => {
    await exportTypstPdf(
      ctxFor("body", {
        options: { [TYPST_PDF_HEADER_FOOTER_OPTION_ID]: "none" },
      }),
    );
    const main = lastMain();
    expect(main).toContain('#set page(paper: "a4", margin: 10mm, fill:');
    expect(main).not.toContain("footer: context");
    expect(main).not.toContain("header: context");
  });

  it("adds the title/date header in full mode", async () => {
    await exportTypstPdf(
      ctxFor("body", {
        options: { [TYPST_PDF_HEADER_FOOTER_OPTION_ID]: "full" },
      }),
    );
    const main = lastMain();
    expect(main).toContain("header: context grid(columns: (1fr, auto)");
    expect(main).toContain('[#"Doc"]'); // deriveTitle(frontmatter.title)
    expect(main).toContain('#datetime.today().display("[year]-[month]-[day]")');
    expect(main).toContain("footer: context align(center");
    expect(main).toContain("margin: (x: 10mm, top: 18mm, bottom: 16mm)");
  });

  it("declares the header/footer option with the three documented modes", () => {
    const groups = typstPdfExporter.optionGroups?.(ctxFor("x")) ?? [];
    const group = groups.find((g) => g.id === "headerFooter");
    expect(group?.options[0].id).toBe(TYPST_PDF_HEADER_FOOTER_OPTION_ID);
    expect(group?.options[0].choices?.map((c) => c.value)).toEqual([
      "none",
      "pages",
      "full",
    ]);
  });
});

describe("Print dialog option ids", () => {
  function lastMain(): string {
    return invokeArgs(mocks.invoke.mock.calls.length - 1).main;
  }

  it("reads the option ids its caller names (Print's ids)", async () => {
    // The Print dialog's choices persist under their own ids — the compile
    // reads the namespace its caller names (print-preview.ts passes
    // PRINT_OPTION_IDS), never an alias of the exporter's.
    await compileTypstPdfToPath(
      ctxFor("body", {
        options: {
          [PRINT_FRONTMATTER_OPTION_ID]: false,
          [PRINT_HEADER_FOOTER_OPTION_ID]: "none",
          [PRINT_STYLE_OPTION_ID]: "theme",
        },
      }),
      "/tmp/out.pdf",
      PRINT_OPTION_IDS,
    );
    const main = lastMain();
    expect(main).not.toContain("radius: 6pt"); // frontmatter card off
    expect(main).toContain('#set page(paper: "a4", margin: 10mm, fill:');
    expect(main).not.toContain("footer: context"); // header/footer none
  });
});
