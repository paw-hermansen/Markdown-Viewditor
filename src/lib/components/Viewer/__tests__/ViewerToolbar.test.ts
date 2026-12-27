// @vitest-environment jsdom
import { render, screen, fireEvent, within } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import ViewerToolbar from "../ViewerToolbar.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";
import {
  registerExporter,
  unregisterExporter,
} from "$lib/export/registry.svelte";
import type { Exporter } from "$lib/export/types";

vi.mock("../ThemeSelector.svelte", () => ({
  default: () => "ThemeSelector",
}));

vi.mock("$lib/export/registry.svelte", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("$lib/export/registry.svelte")>();
  return {
    ...original,
    // The toolbar triggers the lazy exporter load on first use; loading
    // the real built-ins here would pollute the fake-exporter fixtures.
    ensureExporters: vi.fn(async () => {}),
  };
});

const FAKE_EXPORTER: Exporter = {
  id: "test-html",
  label: "Export as HTML",
  description: "Standalone webpage",
  dialogTitle: "Export HTML",
  themeKind: "viewer",
  filter: { name: "HTML", extensions: ["html"] },
  export: vi.fn(async () => ({ warnings: [] })),
};

const FAKE_EXPORTER_2: Exporter = {
  id: "test-pdf",
  label: "Export as PDF",
  description: "PDF document",
  dialogTitle: "Export PDF",
  themeKind: "viewer",
  filter: { name: "PDF", extensions: ["pdf"] },
  export: vi.fn(async () => ({ warnings: [] })),
};

describe("ViewerToolbar", () => {
  beforeEach(() => {
    registerExporter(FAKE_EXPORTER);
  });

  afterEach(() => {
    unregisterExporter("test-html");
    unregisterExporter("test-pdf");
    unregisterExporter("test-docx");
  });

  it("renders the Export button when an exporter is registered", () => {
    render(ViewerToolbar, { props: { onExport: vi.fn() } });
    expect(screen.getByTitle("Export as HTML")).toBeInTheDocument();
  });

  it("renders the Print button when onPrint is provided", () => {
    render(ViewerToolbar, { props: { onPrint: vi.fn() } });
    expect(screen.getByTitle("Print (Ctrl+P)")).toBeInTheDocument();
  });

  it("does not render the Export button when onExport is not provided", () => {
    render(ViewerToolbar, { props: { onPrint: vi.fn() } });
    expect(screen.queryByTitle("Export as HTML")).not.toBeInTheDocument();
  });

  it("does not render the Print button when onPrint is not provided", () => {
    render(ViewerToolbar, { props: { onExport: vi.fn() } });
    expect(screen.queryByTitle("Print (Ctrl+P)")).not.toBeInTheDocument();
  });

  it("calls onExport when the Export button is clicked", async () => {
    const onExport = vi.fn();
    render(ViewerToolbar, { props: { onExport } });
    await fireEvent.click(screen.getByTitle("Export as HTML"));
    expect(onExport).toHaveBeenCalledWith("test-html");
  });

  it("calls onPrint when the Print button is clicked", async () => {
    const onPrint = vi.fn();
    render(ViewerToolbar, { props: { onPrint } });
    await fireEvent.click(screen.getByTitle("Print (Ctrl+P)"));
    expect(onPrint).toHaveBeenCalled();
  });

  describe("with multiple exporters (dropdown)", () => {
    beforeEach(() => {
      registerExporter(FAKE_EXPORTER_2);
    });

    it("renders a dropdown with fixed label", () => {
      render(ViewerToolbar, { props: { onExport: vi.fn() } });
      expect(screen.getByTitle("Export document")).toBeInTheDocument();
      expect(screen.getByText("Export as…")).toBeInTheDocument();
    });

    it("opens dropdown when the button is clicked", async () => {
      render(ViewerToolbar, { props: { onExport: vi.fn() } });
      const button = screen.getByTitle("Export document");
      await fireEvent.click(button);
      // The menu opens after the exporter load is ensured.
      const dropdown = await screen.findByRole("menu");
      expect(within(dropdown).getByText("Export as HTML")).toBeInTheDocument();
      expect(within(dropdown).getByText("Export as PDF")).toBeInTheDocument();
    });

    it("shows descriptions in dropdown items", async () => {
      render(ViewerToolbar, { props: { onExport: vi.fn() } });
      await fireEvent.click(screen.getByTitle("Export document"));
      expect(await screen.findByText("Standalone webpage")).toBeInTheDocument();
      expect(screen.getByText("PDF document")).toBeInTheDocument();
    });

    it("shows footer toggle in dropdown", async () => {
      render(ViewerToolbar, { props: { onExport: vi.fn() } });
      await fireEvent.click(screen.getByTitle("Export document"));
      expect(
        await screen.findByText("Show export and print confirmation"),
      ).toBeInTheDocument();
    });

    it("lists exporters alphabetically by label", async () => {
      // Registered last, but sorts first.
      registerExporter({
        id: "test-docx",
        label: "Export as DOCX",
        description: "Word document",
        dialogTitle: "Export DOCX",
        themeKind: "neutral",
        filter: { name: "DOCX", extensions: ["docx"] },
        export: vi.fn(async () => ({ warnings: [] })),
      });
      render(ViewerToolbar, { props: { onExport: vi.fn() } });
      await fireEvent.click(screen.getByTitle("Export document"));
      const dropdown = await screen.findByRole("menu");
      const labels = within(dropdown)
        .getAllByRole("menuitemradio")
        .map((el) => el.querySelector(".item-label")?.textContent);
      expect(labels).toEqual([
        "Export as DOCX",
        "Export as HTML",
        "Export as PDF",
      ]);
    });

    it("calls onExport when a dropdown item is clicked", async () => {
      const onExport = vi.fn();
      render(ViewerToolbar, { props: { onExport } });
      await fireEvent.click(screen.getByTitle("Export document"));
      const dropdown = await screen.findByRole("menu");
      await fireEvent.click(within(dropdown).getByText("Export as HTML"));
      expect(onExport).toHaveBeenCalledWith("test-html");
    });
  });

  it("has no accessibility violations", async () => {
    const { container } = render(ViewerToolbar, {
      props: { onPrint: vi.fn(), onExport: vi.fn() },
    });
    await checkA11y(container);
  });

  it("does not render the Pretty Symbols selector", () => {
    render(ViewerToolbar, { props: { onPrint: vi.fn(), onExport: vi.fn() } });
    expect(
      screen.queryByTitle("Pretty symbols in code blocks"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Pretty Symbols")).not.toBeInTheDocument();
  });
});
