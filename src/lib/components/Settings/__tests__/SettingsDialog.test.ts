// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import SettingsDialog from "../SettingsDialog.svelte";
import { checkA11y } from "$lib/utils/__tests__/a11y-helper";
import type { PrettyMode } from "$lib/types";

const { mockSettingsState, mockUpdateSetting } = vi.hoisted(() => {
  type Mode = "off" | "names" | "names+operators";
  const state: {
    prettySymbols: Mode;
    editorWordWrap: boolean;
    editorLineNumbers: boolean;
    exportConfirmDismissed: boolean;
  } = {
    prettySymbols: "off",
    editorWordWrap: false,
    editorLineNumbers: true,
    exportConfirmDismissed: false,
  };
  const updateSetting = vi.fn((key: string, value: unknown) => {
    if (key === "editorWordWrap") state.editorWordWrap = value as boolean;
    else if (key === "editorLineNumbers")
      state.editorLineNumbers = value as boolean;
    else if (key === "exportConfirmDismissed")
      state.exportConfirmDismissed = value as boolean;
    else state.prettySymbols = value as Mode;
  });
  return { mockSettingsState: state, mockUpdateSetting: updateSetting };
});

vi.mock("$lib/stores/settings.svelte", () => ({
  settingsState: mockSettingsState,
  updateSetting: mockUpdateSetting,
  exportConfirmSettingLabel: () => "Show export and print confirmation",
}));

function radio(mode: PrettyMode): HTMLInputElement {
  const value = screen
    .getAllByRole("radio")
    .find((el) => (el as HTMLInputElement).value === mode);
  if (!value) throw new Error(`no radio for ${mode}`);
  return value as HTMLInputElement;
}

describe("SettingsDialog", () => {
  beforeEach(() => {
    mockSettingsState.prettySymbols = "off";
    mockSettingsState.editorWordWrap = false;
    mockSettingsState.editorLineNumbers = true;
    mockSettingsState.exportConfirmDismissed = false;
    mockUpdateSetting.mockClear();
  });

  it("renders nothing when closed", () => {
    render(SettingsDialog, { props: { open: false, onClose: vi.fn() } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders heading, scope note and three radio options with descriptions", () => {
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });
    expect(
      screen.getByRole("heading", { name: "Settings" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Code blocks" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "Pretty symbols" }),
    ).toBeInTheDocument();

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(
      screen.getByText("Code shows the source exactly as written"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Nat → ℕ, Real → ℝ, And → ∧ …"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Also -> → →, <= → ≤, != → ≠ …"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/supported languages \(Lean 4 today\)/),
    ).toBeInTheDocument();
  });

  it("checks the current prettySymbols value", () => {
    mockSettingsState.prettySymbols = "names";
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });
    expect(radio("names").checked).toBe(true);
    expect(radio("off").checked).toBe(false);
    expect(radio("names+operators").checked).toBe(false);
  });

  it("updates the setting and reflects each selected mode", async () => {
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });

    await fireEvent.click(radio("names"));
    expect(mockUpdateSetting).toHaveBeenCalledWith("prettySymbols", "names");
    expect(radio("names").checked).toBe(true);

    await fireEvent.click(radio("names+operators"));
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      "prettySymbols",
      "names+operators",
    );
    expect(radio("names+operators").checked).toBe(true);

    await fireEvent.click(radio("off"));
    expect(mockUpdateSetting).toHaveBeenCalledWith("prettySymbols", "off");
    expect(radio("off").checked).toBe(true);
  });

  it("renders the Editor word wrap checkbox unchecked by default", () => {
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });
    expect(screen.getByRole("heading", { name: "Editor" })).toBeInTheDocument();
    const checkbox = screen.getByRole("checkbox", { name: /Word wrap/ });
    expect(checkbox).not.toBeChecked();
  });

  it("reflects editorWordWrap and updates it on toggle", async () => {
    mockSettingsState.editorWordWrap = true;
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });
    const checkbox = screen.getByRole("checkbox", { name: /Word wrap/ });
    expect(checkbox).toBeChecked();

    await fireEvent.click(checkbox);
    expect(mockUpdateSetting).toHaveBeenCalledWith("editorWordWrap", false);
    expect(checkbox).not.toBeChecked();

    await fireEvent.click(checkbox);
    expect(mockUpdateSetting).toHaveBeenLastCalledWith("editorWordWrap", true);
    expect(checkbox).toBeChecked();
  });

  it("renders the Editor line numbers checkbox checked by default", () => {
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });
    const checkbox = screen.getByRole("checkbox", { name: /Line numbers/ });
    expect(checkbox).toBeChecked();
  });

  it("reflects editorLineNumbers and updates it on toggle", async () => {
    mockSettingsState.editorLineNumbers = false;
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });
    const checkbox = screen.getByRole("checkbox", { name: /Line numbers/ });
    expect(checkbox).not.toBeChecked();

    await fireEvent.click(checkbox);
    expect(mockUpdateSetting).toHaveBeenCalledWith("editorLineNumbers", true);
    expect(checkbox).toBeChecked();

    await fireEvent.click(checkbox);
    expect(mockUpdateSetting).toHaveBeenLastCalledWith(
      "editorLineNumbers",
      false,
    );
    expect(checkbox).not.toBeChecked();
  });

  it("renders the Export & print confirmation checkbox checked by default", () => {
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });
    expect(
      screen.getByRole("heading", { name: "Export & print" }),
    ).toBeInTheDocument();
    const checkbox = screen.getByRole("checkbox", {
      name: /Show export and print confirmation/,
    });
    expect(checkbox).toBeChecked();
  });

  it("reflects exportConfirmDismissed inverted and updates it on toggle", async () => {
    mockSettingsState.exportConfirmDismissed = true;
    render(SettingsDialog, { props: { open: true, onClose: vi.fn() } });
    const checkbox = screen.getByRole("checkbox", {
      name: /Show export and print confirmation/,
    });
    expect(checkbox).not.toBeChecked();

    await fireEvent.click(checkbox);
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      "exportConfirmDismissed",
      false,
    );
    expect(checkbox).toBeChecked();

    await fireEvent.click(checkbox);
    expect(mockUpdateSetting).toHaveBeenLastCalledWith(
      "exportConfirmDismissed",
      true,
    );
    expect(checkbox).not.toBeChecked();
  });

  it("calls onClose on close button click", async () => {
    const onClose = vi.fn();
    render(SettingsDialog, { props: { open: true, onClose } });
    await fireEvent.click(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalled();
  });

  it("calls onClose on Escape key", async () => {
    const onClose = vi.fn();
    render(SettingsDialog, { props: { open: true, onClose } });
    const dialog = screen.getByRole("dialog");
    await fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("calls onClose on backdrop click", async () => {
    const onClose = vi.fn();
    render(SettingsDialog, { props: { open: true, onClose } });
    const backdrop = screen.getByRole("presentation");
    await fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalled();
  });

  it("does not call onClose on dialog content click", async () => {
    const onClose = vi.fn();
    render(SettingsDialog, { props: { open: true, onClose } });
    await fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(SettingsDialog, {
      props: { open: true, onClose: vi.fn() },
    });
    await checkA11y(container);
  });
});
