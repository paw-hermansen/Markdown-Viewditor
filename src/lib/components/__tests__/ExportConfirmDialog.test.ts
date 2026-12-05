// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";
import ExportConfirmDialog from "$lib/components/ExportConfirmDialog.svelte";
import type { OptionGroup } from "$lib/export/types";
import {
  TYPST_PDF_STYLE_OPTION_ID,
  PRINT_STYLE_OPTION_ID,
} from "$lib/export/option-ids";

import {
  exportConfirmState,
  showExportConfirmDialog,
  resolveExportConfirm,
} from "$lib/stores/export-confirm-dialog.svelte";

describe("export-confirm-dialog store", () => {
  beforeEach(() => {
    exportConfirmState.current = null;
  });

  it("sets current request when showExportConfirmDialog is called", async () => {
    const promise = showExportConfirmDialog({
      title: "Export HTML",
      themeKind: "viewer",
      themeLabel: "GitHub Dark",
      actionLabel: "Export",
      exportOnly: true,
      optionGroups: [],
      currentOptions: {},
    });

    expect(exportConfirmState.current).not.toBeNull();
    expect(exportConfirmState.current!.title).toBe("Export HTML");
    expect(exportConfirmState.current!.themeLabel).toBe("GitHub Dark");
    expect(exportConfirmState.current!.actionLabel).toBe("Export");
    expect(exportConfirmState.current!.exportOnly).toBe(true);
    expect(exportConfirmState.current!.themeKind).toBe("viewer");
    expect(exportConfirmState.current!.optionGroups).toEqual([]);

    resolveExportConfirm({ confirmed: true });
    await promise;
  });

  it("resolves with the provided result", async () => {
    const promise = showExportConfirmDialog({
      title: "Print / PDF",
      themeKind: "viewer",
      themeLabel: "Monokai",
      actionLabel: "Print",
      exportOnly: false,
      optionGroups: [],
      currentOptions: {},
    });

    resolveExportConfirm({ confirmed: true });
    const result = await promise;
    expect(result.confirmed).toBe(true);
  });

  it("clears current after resolution", async () => {
    const promise = showExportConfirmDialog({
      title: "Export HTML",
      themeKind: "viewer",
      themeLabel: "GitHub Dark",
      actionLabel: "Export",
      exportOnly: true,
      optionGroups: [],
      currentOptions: {},
    });

    resolveExportConfirm({ confirmed: false });
    await promise;
    expect(exportConfirmState.current).toBeNull();
  });

  it("resolves with confirmed=false when cancelled", async () => {
    const promise = showExportConfirmDialog({
      title: "Export HTML",
      themeKind: "viewer",
      themeLabel: "GitHub Dark",
      actionLabel: "Export",
      exportOnly: true,
      optionGroups: [],
      currentOptions: {},
    });

    resolveExportConfirm({ confirmed: false });
    const result = await promise;
    expect(result.confirmed).toBe(false);
  });

  it("a superseded pending dialog resolves as not confirmed", async () => {
    const first = showExportConfirmDialog({
      title: "Export HTML",
      themeKind: "viewer",
      themeLabel: "GitHub Dark",
      actionLabel: "Export",
      exportOnly: true,
      optionGroups: [],
      currentOptions: {},
    });
    const second = showExportConfirmDialog({
      title: "Print / PDF",
      themeKind: "viewer",
      themeLabel: "Monokai",
      actionLabel: "Print",
      exportOnly: false,
      optionGroups: [],
      currentOptions: {},
    });

    // The displaced waiter resolves instead of hanging forever; the second
    // request is the dialog now on screen.
    const firstResult = await first;
    expect(firstResult.confirmed).toBe(false);
    expect(exportConfirmState.current!.title).toBe("Print / PDF");

    resolveExportConfirm({ confirmed: true });
    const secondResult = await second;
    expect(secondResult.confirmed).toBe(true);
    expect(exportConfirmState.current).toBeNull();
  });

  it("stores platform-specific action label", async () => {
    const promise = showExportConfirmDialog({
      title: "Print / PDF",
      themeKind: "viewer",
      themeLabel: "Nord",
      actionLabel: "Print",
      exportOnly: false,
      optionGroups: [],
      currentOptions: {},
    });

    expect(exportConfirmState.current!.actionLabel).toBe("Print");
    expect(exportConfirmState.current!.exportOnly).toBe(false);

    resolveExportConfirm({ confirmed: true });
    await promise;
  });

  it("carries resolved options back through the promise", async () => {
    const promise = showExportConfirmDialog({
      title: "Export ODT",
      themeKind: "neutral",
      themeLabel: "",
      actionLabel: "Export",
      exportOnly: true,
      optionGroups: [],
      currentOptions: { "odt.rasterizeMath": false },
    });

    resolveExportConfirm({
      confirmed: true,
      options: { "odt.rasterizeMath": true, "odt.rasterResolution": 3 },
    });
    const result = await promise;
    expect(result.options).toEqual({
      "odt.rasterizeMath": true,
      "odt.rasterResolution": 3,
    });
  });

  it("has no accessibility violations", async () => {
    exportConfirmState.current = {
      title: "Export HTML",
      themeKind: "viewer",
      themeLabel: "GitHub Dark",
      actionLabel: "Export",
      exportOnly: true,
      optionGroups: [],
      currentOptions: {},
      resolve: () => {},
    };
    const { container } = render(ExportConfirmDialog);
    await checkA11y(container);
    exportConfirmState.current = null;
  });
});

describe("export-confirm-dialog setting hint", () => {
  beforeEach(() => {
    exportConfirmState.current = null;
  });

  function openHintDialog(exportOnly: boolean) {
    return showExportConfirmDialog({
      title: exportOnly ? "Export PDF" : "Print / PDF",
      themeKind: "viewer",
      themeLabel: "GitHub Dark",
      actionLabel: "Export",
      exportOnly,
      optionGroups: [],
      currentOptions: {},
    });
  }

  it("names the Export as… menu setting (non-macOS)", async () => {
    const promise = openHintDialog(false);
    render(ExportConfirmDialog);
    await tick();

    const hint = screen.getByText(/turn this confirmation off/);
    expect(hint).toHaveTextContent("Show export and print confirmation");
    expect(hint).toHaveTextContent("Export as…");

    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("names the Export as… menu setting (macOS)", async () => {
    const promise = openHintDialog(true);
    render(ExportConfirmDialog);
    await tick();

    const hint = screen.getByText(/turn this confirmation off/);
    expect(hint).toHaveTextContent("Show export confirmation");
    expect(hint).not.toHaveTextContent("Show export and print confirmation");

    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("no longer offers a 'do not show again' checkbox", async () => {
    const promise = openHintDialog(false);
    render(ExportConfirmDialog);
    await tick();

    expect(screen.queryByText("Do not show this message again")).toBeNull();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    resolveExportConfirm({ confirmed: false });
    await promise;
  });
});

describe("export-confirm-dialog select options", () => {
  const optionGroups: OptionGroup[] = [
    {
      id: "resolution",
      label: "Image resolution",
      options: [
        {
          id: "odt.rasterResolution",
          label: "Resolution",
          kind: "select",
          value: 2,
          choices: [
            { value: 1, label: "1x (96 DPI)" },
            { value: 2, label: "2x (192 DPI)" },
            { value: 3, label: "3x (288 DPI)" },
          ],
        },
      ],
    },
  ];

  function openDialog(
    currentOptions: Record<string, unknown> = { "odt.rasterResolution": 2 },
  ) {
    return showExportConfirmDialog({
      title: "Export ODT",
      themeKind: "neutral",
      themeLabel: "",
      actionLabel: "Export",
      exportOnly: true,
      optionGroups,
      currentOptions,
    });
  }

  beforeEach(() => {
    exportConfirmState.current = null;
  });

  it("renders a themed select field instead of a native select", async () => {
    const promise = openDialog();
    render(ExportConfirmDialog);
    await tick();

    expect(document.querySelector("select")).toBeNull();
    const trigger = screen.getByRole("button", { name: "Resolution" });
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveTextContent("2x (192 DPI)");

    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("carries the chosen select value into the resolved options", async () => {
    const promise = openDialog();
    render(ExportConfirmDialog);
    await tick();

    await fireEvent.click(screen.getByRole("button", { name: "Resolution" }));
    await tick();
    await fireEvent.click(screen.getByRole("option", { name: "3x (288 DPI)" }));
    await tick();
    await fireEvent.click(screen.getByRole("button", { name: "Export" }));

    const result = await promise;
    expect(result.confirmed).toBe(true);
    expect(result.options).toEqual({ "odt.rasterResolution": 3 });
  });

  it("maps select values by type, not by string identity", async () => {
    const promise = openDialog({ "odt.rasterResolution": 1 });
    render(ExportConfirmDialog);
    await tick();

    await fireEvent.click(screen.getByRole("button", { name: "Resolution" }));
    await tick();
    await fireEvent.click(screen.getByRole("option", { name: "2x (192 DPI)" }));
    await tick();
    await fireEvent.click(screen.getByRole("button", { name: "Export" }));

    const result = await promise;
    expect(result.options?.["odt.rasterResolution"]).toBe(2);
  });

  it("has no accessibility violations with a select group", async () => {
    exportConfirmState.current = {
      title: "Export ODT",
      themeKind: "neutral",
      themeLabel: "",
      actionLabel: "Export",
      exportOnly: true,
      optionGroups,
      currentOptions: { "odt.rasterResolution": 2 },
      resolve: () => {},
    };
    const { container } = render(ExportConfirmDialog);
    await checkA11y(container);
    exportConfirmState.current = null;
  });

  it("dismisses on Escape even when focus is outside the dialog", async () => {
    // Regression: with focus on the toolbar trigger behind the dialog,
    // the document-level keydown listener should still resolve the dialog.
    const promise = openDialog();
    render(ExportConfirmDialog);
    await tick();

    // Move focus outside the dialog — mirrors the DropdownButton.pick()
    // timing where focus stays on the toolbar Export trigger.
    document.body.focus();
    await fireEvent.keyDown(document.body, { key: "Escape" });

    const result = await promise;
    expect(result.confirmed).toBe(false);
  });

  it("focuses the Export button by default so Enter activates it", async () => {
    // Default action per WAI-ARIA APG: non-destructive dialogs should
    // focus the primary action so Enter confirms immediately.
    openDialog();
    render(ExportConfirmDialog);
    await tick();

    const exportButton = screen.getByRole("button", { name: "Export" });
    expect(document.activeElement).toBe(exportButton);
  });
});

describe("export-confirm-dialog output theme line", () => {
  const NEUTRAL_LABEL = "Printer Friendly / Neutral";
  const styleGroup: OptionGroup[] = [
    {
      id: "style",
      label: "Theme",
      options: [
        {
          id: TYPST_PDF_STYLE_OPTION_ID,
          label: "Theme",
          kind: "select",
          value: "neutral-dark",
          choices: [
            { value: "theme", label: "Current theme" },
            { value: "neutral-dark", label: "Neutral when dark" },
            { value: "neutral-always", label: "Always neutral" },
          ],
        },
      ],
    },
  ];

  beforeEach(() => {
    exportConfirmState.current = null;
  });

  function open(
    overrides: Partial<Parameters<typeof showExportConfirmDialog>[0]> = {},
  ) {
    return showExportConfirmDialog({
      title: "Print",
      themeKind: "viewer",
      themeLabel: "GitHub Dark",
      actionLabel: "Print",
      exportOnly: false,
      optionGroups: [],
      currentOptions: {},
      ...overrides,
    });
  }

  it("names the neutral theme for always-neutral exporters (ODT/DOCX)", async () => {
    const promise = open({
      themeKind: "neutral",
      themeLabel: "",
      title: "Export ODT",
    });
    render(ExportConfirmDialog);
    await tick();
    expect(screen.getByText(/Output theme:/)).toHaveTextContent(
      `Output theme: ${NEUTRAL_LABEL}`,
    );
    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("names the viewer theme for viewer-theme exporters (HTML)", async () => {
    const promise = open({ title: "Export HTML", exportOnly: true });
    render(ExportConfirmDialog);
    await tick();
    expect(screen.getByText(/Output theme:/)).toHaveTextContent(
      "Output theme: GitHub Dark",
    );
    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("resolves the Theme option to neutral for the default policy on dark backgrounds", async () => {
    const promise = open({
      optionGroups: styleGroup,
      currentOptions: { [TYPST_PDF_STYLE_OPTION_ID]: "neutral-dark" },
      darkBackground: true,
    });
    render(ExportConfirmDialog);
    await tick();
    expect(screen.getByText(/Output theme:/)).toHaveTextContent(
      `Output theme: ${NEUTRAL_LABEL}`,
    );
    expect(screen.queryByText(/Dark background/)).toBeNull();
    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("keeps the viewer theme with ink warning when Current theme is picked on dark", async () => {
    const promise = open({
      optionGroups: styleGroup,
      currentOptions: { [TYPST_PDF_STYLE_OPTION_ID]: "theme" },
      darkBackground: true,
    });
    render(ExportConfirmDialog);
    await tick();
    expect(screen.getByText(/Output theme:/)).toHaveTextContent(
      "Output theme: GitHub Dark",
    );
    expect(screen.getByText(/Dark background/)).toBeInTheDocument();
    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("keeps light backgrounds on the viewer theme without a warning", async () => {
    const promise = open({
      optionGroups: styleGroup,
      currentOptions: { [TYPST_PDF_STYLE_OPTION_ID]: "neutral-dark" },
      darkBackground: false,
    });
    render(ExportConfirmDialog);
    await tick();
    expect(screen.getByText(/Output theme:/)).toHaveTextContent(
      "Output theme: GitHub Dark",
    );
    expect(screen.queryByText(/Dark background/)).toBeNull();
    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("re-derives the line live when the Theme select changes", async () => {
    const promise = open({
      optionGroups: styleGroup,
      currentOptions: { [TYPST_PDF_STYLE_OPTION_ID]: "theme" },
      darkBackground: true,
    });
    render(ExportConfirmDialog);
    await tick();
    const line = screen.getByText(/Output theme:/);
    expect(line).toHaveTextContent("Output theme: GitHub Dark");
    expect(screen.getByText(/Dark background/)).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    await tick();
    await fireEvent.click(
      screen.getByRole("option", { name: "Neutral when dark" }),
    );
    await tick();

    expect(line).toHaveTextContent(`Output theme: ${NEUTRAL_LABEL}`);
    expect(screen.queryByText(/Dark background/)).toBeNull();

    resolveExportConfirm({ confirmed: false });
    await promise;
  });

  it("drops the old explanatory copy", async () => {
    const promise = open();
    render(ExportConfirmDialog);
    await tick();
    expect(screen.queryByText(/current viewer theme/)).toBeNull();
    expect(
      screen.queryByText(
        /select "Printer Friendly \/ Neutral" in the theme selector/,
      ),
    ).toBeNull();
    expect(screen.queryByText(/neutral, printer-friendly style/)).toBeNull();
    resolveExportConfirm({ confirmed: false });
    await promise;
  });
});

describe("export-confirm-dialog Theme option ids", () => {
  beforeEach(() => {
    exportConfirmState.current = null;
  });

  function styleGroupFor(id: string): OptionGroup[] {
    return [
      {
        id: "style",
        label: "Theme",
        options: [
          {
            id,
            label: "Theme",
            kind: "select",
            value: "theme",
            choices: [
              { value: "theme", label: "Current theme" },
              { value: "neutral-dark", label: "Neutral when dark" },
            ],
          },
        ],
      },
    ];
  }

  it("resolves the live line through the Print dialog's own Theme id", async () => {
    // The Print dialog remembers its Theme choice separately, so its
    // control carries `print.style` — the line must resolve through it
    // exactly like the exporter's `typst-pdf.style`.
    const promise = showExportConfirmDialog({
      title: "Print",
      themeKind: "viewer",
      themeLabel: "GitHub Dark",
      actionLabel: "Print",
      exportOnly: false,
      optionGroups: styleGroupFor(PRINT_STYLE_OPTION_ID),
      currentOptions: { [PRINT_STYLE_OPTION_ID]: "theme" },
      darkBackground: true,
    });
    render(ExportConfirmDialog);
    await tick();
    expect(screen.getByText(/Output theme:/)).toHaveTextContent(
      "Output theme: GitHub Dark",
    );
    expect(screen.getByText(/Dark background/)).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    await tick();
    await fireEvent.click(
      screen.getByRole("option", { name: "Neutral when dark" }),
    );
    await tick();
    expect(screen.getByText(/Output theme:/)).toHaveTextContent(
      "Output theme: Printer Friendly / Neutral",
    );
    expect(screen.queryByText(/Dark background/)).toBeNull();

    resolveExportConfirm({ confirmed: false });
    await promise;
  });
});
