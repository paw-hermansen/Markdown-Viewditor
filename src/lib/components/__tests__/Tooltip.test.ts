// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import Tooltip from "../Tooltip.svelte";
import { tooltipState, hideTooltip } from "$lib/stores/tooltip.svelte";

async function show(text: string) {
  tooltipState.text = text;
  tooltipState.anchor = { x: 100, y: 100, w: 40, h: 20 };
  tooltipState.visible = true;
  await tick();
}

describe("Tooltip", () => {
  afterEach(() => hideTooltip());

  it("renders plain text without keycaps", async () => {
    render(Tooltip);
    await show("Dismiss this entry");
    expect(screen.getByText("Dismiss this entry")).toBeTruthy();
    expect(screen.queryAllByRole("tooltip").length).toBe(1);
  });

  it("renders a two-line link display with a muted origin", async () => {
    render(Tooltip);
    tooltipState.text = "docs/CustomThemes.md";
    tooltipState.sub = "github.com/paw-hermansen/Markdown-Viewditor";
    tooltipState.anchor = { x: 10, y: 10, w: 10, h: 10 };
    tooltipState.visible = true;
    await tick();
    expect(screen.getByText("docs/CustomThemes.md")).toBeTruthy();
    expect(
      screen.getByText("github.com/paw-hermansen/Markdown-Viewditor"),
    ).toBeTruthy();
  });

  it("splits a trailing shortcut into keycap chips", async () => {
    render(Tooltip);
    await show("New File (Ctrl+N)");
    expect(screen.getByText("New File")).toBeTruthy();
    expect(screen.getByText("Ctrl")).toBeTruthy();
    expect(screen.getByText("N")).toBeTruthy();
  });

  it('renders alternative shortcuts as separate groups joined by "or"', async () => {
    render(Tooltip);
    await show("Redo (Ctrl+Y, or Ctrl+Shift+Z)");
    expect(screen.getByText("Redo")).toBeTruthy();
    expect(screen.getByText("Y")).toBeTruthy();
    expect(screen.getByText("Shift")).toBeTruthy();
    expect(screen.getByText("Z")).toBeTruthy();
    expect(screen.getByText("or")).toBeTruthy();
  });

  it("handles bare plus/minus keys without splitting them away", async () => {
    render(Tooltip);
    await show("Zoom in (Ctrl++)");
    expect(screen.getByText("Zoom in")).toBeTruthy();
    expect(screen.getByText("Ctrl")).toBeTruthy();
    expect(screen.getByText("+")).toBeTruthy();
  });

  it("keeps prose parentheticals as text instead of keycap chips", async () => {
    render(Tooltip);
    await show("Latest warnings (last 24 hours)");
    expect(screen.getByText("Latest warnings (last 24 hours)")).toBeTruthy();
    expect(screen.queryAllByRole("tooltip").length).toBe(1);
  });

  it('never reads a path as a shortcut, even ending in "(1)"', async () => {
    render(Tooltip);
    await show("/home/u/docs/notes (1)");
    expect(screen.getByText("/home/u/docs/notes (1)")).toBeTruthy();
    expect(screen.queryByText("1")).toBeNull();
  });

  it("renders update notices as plain text", async () => {
    render(Tooltip);
    await show("Update available: v1.2.0");
    expect(screen.getByText("Update available: v1.2.0")).toBeTruthy();
    expect(screen.queryByText("v1.2.0", { exact: true })).toBeNull();
  });

  it("renders nothing while hidden", async () => {
    render(Tooltip);
    await show("Tip");
    hideTooltip();
    await tick();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
