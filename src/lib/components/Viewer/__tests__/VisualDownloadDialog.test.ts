// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import VisualDownloadDialog from "../VisualDownloadDialog.svelte";
import type { VisualSource } from "$lib/utils/visual-source";
import {
  IMAGE_RESOLUTION_OPTION_ID,
  IMAGE_TRANSPARENT_BG_OPTION_ID,
} from "$lib/export/option-ids";

const MERMAID: VisualSource = {
  id: 0,
  kind: "mermaid",
  source: "graph LR\n A-->B",
  options: {},
};

function setup(
  initialOptions: Record<string, unknown> = {
    [IMAGE_RESOLUTION_OPTION_ID]: 2,
    [IMAGE_TRANSPARENT_BG_OPTION_ID]: false,
  },
) {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();
  render(VisualDownloadDialog, {
    props: { visual: MERMAID, initialOptions, onCancel, onConfirm },
  });
  return { onCancel, onConfirm };
}

describe("VisualDownloadDialog", () => {
  it("shows the kind-specific title and prefilled persisted options", () => {
    setup({
      [IMAGE_RESOLUTION_OPTION_ID]: 3,
      [IMAGE_TRANSPARENT_BG_OPTION_ID]: true,
    });
    expect(
      screen.getByRole("heading", {
        name: "Download Mermaid diagram as PNG",
      }),
    ).toBeTruthy();
    const resolution = screen.getByRole("button", { name: "Resolution" });
    expect(resolution.textContent).toContain("3× (288 DPI)");
    const toggle = screen.getByRole("checkbox", {
      name: "Transparent background",
    }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
  });

  it("returns changed options on confirm and leaves initial options untouched", async () => {
    const initial = {
      [IMAGE_RESOLUTION_OPTION_ID]: 2,
      [IMAGE_TRANSPARENT_BG_OPTION_ID]: false,
    };
    const { onConfirm } = setup(initial);

    await fireEvent.click(screen.getByRole("button", { name: "Resolution" }));
    await fireEvent.click(screen.getByRole("option", { name: "4× (384 DPI)" }));
    await fireEvent.click(
      screen.getByRole("checkbox", { name: "Transparent background" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Save PNG…" }));

    expect(onConfirm).toHaveBeenCalledWith({
      [IMAGE_RESOLUTION_OPTION_ID]: 4,
      [IMAGE_TRANSPARENT_BG_OPTION_ID]: true,
    });
    expect(initial[IMAGE_TRANSPARENT_BG_OPTION_ID]).toBe(false);
  });

  it("cancels from Cancel and Escape", async () => {
    const { onCancel, onConfirm } = setup();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
