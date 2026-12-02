// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";

interface CompileArgs {
  main: string;
  files: [string, number[]][];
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

import { exportTypstPdf, typstPdfExporter } from "../exporters/typst-pdf";
import { OPTION_SETTING } from "../option-settings";
import { PDF_OPTION_ID, TYPST_PDF_OPTION_ID } from "../option-ids";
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
    expect(args.main).toContain('#set page(paper: "a4", margin: 10mm');
    expect(args.main).toContain('= #"T" <t>');
    expect(args.main).toContain('#"Hello"');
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
    expect(Array.isArray(args.files[0][1])).toBe(true);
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
    expect(TYPST_PDF_OPTION_ID).not.toBe(PDF_OPTION_ID);
    expect(OPTION_SETTING[TYPST_PDF_OPTION_ID]).toBeDefined();
    const ids = typstPdfExporter.optionGroups?.(ctxFor("x")) ?? [];
    expect(ids[0].options[0].id).toBe(TYPST_PDF_OPTION_ID);
    expect(typstPdfExporter.id).toBe("typst-pdf");
    expect(typstPdfExporter.themeCapable).toBe(true);
  });
});
