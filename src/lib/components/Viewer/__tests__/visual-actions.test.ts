// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachVisualActions,
  type VisualActionsController,
  type VisualActionRequest,
} from "../visual-actions";
import type { VisualSource } from "$lib/utils/visual-source";

let controller: VisualActionsController | null = null;

afterEach(() => {
  controller?.destroy();
  controller = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const MERMAID: VisualSource = {
  id: 0,
  kind: "mermaid",
  source: "graph LR\n A-->B",
  options: { align: "left", maxWidth: 600 },
  renderWidthPx: 600,
};

const MATH: VisualSource = {
  id: 1,
  kind: "math",
  source: "x^2",
  options: { align: "center" },
};

interface MountOptions {
  html?: string;
  visuals?: VisualSource[];
}

function mount(options: MountOptions = {}) {
  document.body.innerHTML =
    options.html ??
    `<div id="root">
      <div class="mermaid-block" data-align="left" style="--mermaid-max-width: 600px" data-visual-id="0"><svg></svg></div>
      <p class="katex-block" data-align="center" data-visual-id="1">x²</p>
    </div>`;
  const root = document.getElementById("root") as HTMLElement;
  const visuals = options.visuals ?? [MERMAID, MATH];
  const onDownloadRequest = vi.fn<(request: VisualActionRequest) => void>();
  controller = attachVisualActions({ root, visuals, onDownloadRequest });
  return {
    root,
    visuals,
    onDownloadRequest,
    shells: Array.from(
      root.querySelectorAll<HTMLElement>(".visual-download-block"),
    ),
    buttons: Array.from(
      root.querySelectorAll<HTMLButtonElement>(".visual-download-btn"),
    ),
    button: root.querySelector<HTMLButtonElement>(".visual-download-btn"),
  };
}

function pointer(
  type: string,
  target: EventTarget,
  options: {
    pointerId?: number;
    pointerType?: string;
    x?: number;
    y?: number;
  } = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: options.x ?? 0,
    clientY: options.y ?? 0,
  });
  Object.defineProperty(event, "pointerId", {
    value: options.pointerId ?? 1,
  });
  Object.defineProperty(event, "pointerType", {
    value: options.pointerType ?? "touch",
  });
  target.dispatchEvent(event);
}

describe("visual download controller", () => {
  it("wraps marked visuals, copies shell attributes and keeps the block inside", () => {
    const { root, shells, buttons, button } = mount();
    expect(shells).toHaveLength(2);
    expect(shells[0].dataset.visualDownloadBlock).toBe("0");
    expect(shells[0].dataset.visualKind).toBe("mermaid");
    expect(shells[0].dataset.visualAlign).toBe("left");
    expect(shells[0].style.getPropertyValue("--visual-mermaid-max-width")).toBe(
      "600px",
    );

    const block = shells[0].querySelector<HTMLElement>(
      ':scope > [data-visual-id="0"]',
    );
    expect(block?.classList.contains("mermaid-block")).toBe(true);
    expect(button?.tagName).toBe("BUTTON");
    expect(button?.type).toBe("button");
    expect(button?.parentElement).toBe(shells[0]);
    expect(button?.getAttribute("aria-label")).toBe(
      "Download Mermaid diagram as PNG",
    );
    expect(button?.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button?.getAttribute("aria-expanded")).toBe("false");
    expect(button?.title).toBe("Download Mermaid diagram as PNG");
    expect(buttons[1].getAttribute("aria-label")).toBe(
      "Download math formula as PNG",
    );
    // Unmarked elements stay untouched.
    expect(
      root.querySelectorAll(":scope > .visual-download-block"),
    ).toHaveLength(2);
  });

  it("ignores records with missing or already-wrapped targets", () => {
    const { root } = mount({
      html: `<div id="root"><p data-visual-id="5">x</p></div>`,
      visuals: [MERMAID],
    });
    expect(root.querySelector(".visual-download-block")).toBeNull();
  });

  it("restores the original DOM on destroy", () => {
    const { root } = mount();
    controller?.destroy();
    controller = null;
    expect(root.querySelector(".visual-download-block")).toBeNull();
    expect(root.querySelector(".visual-download-btn")).toBeNull();
    expect(root.querySelector(':scope > [data-visual-id="0"]')).toBeTruthy();
    expect(root.querySelector(':scope > [data-visual-id="1"]')).toBeTruthy();
  });

  it("follows the shared reveal lifecycle", () => {
    const { root, shells, buttons, button, onDownloadRequest } = mount();
    expect(button?.querySelector(".visual-download-icon svg")).toBeTruthy();
    button?.click();
    expect(onDownloadRequest).toHaveBeenCalledTimes(1);
    expect(onDownloadRequest.mock.calls[0][0].visual).toBe(MERMAID);
    expect(onDownloadRequest.mock.calls[0][0].block).toBe(
      shells[0].querySelector('[data-visual-id="0"]'),
    );

    const block = shells[0].querySelector<HTMLElement>(
      '[data-visual-id="0"]',
    ) as HTMLElement;
    pointer("pointerdown", block, { x: 10, y: 10 });
    pointer("pointerup", block, { x: 11, y: 11 });
    expect(shells[0].classList.contains("is-revealed")).toBe(true);
    expect(shells[1].classList.contains("is-revealed")).toBe(false);

    // Second tap on the now-visible button activates it.
    pointer("pointerdown", buttons[0], { x: 11, y: 11 });
    pointer("pointerup", buttons[0], { x: 11, y: 11 });
    buttons[0].click();
    expect(onDownloadRequest).toHaveBeenCalledTimes(2);

    // Outside tap and scroll dismiss.
    pointer("pointerdown", root);
    pointer("pointerup", root);
    expect(shells[0].classList.contains("is-revealed")).toBe(false);
    pointer("pointerdown", block);
    pointer("pointerup", block);
    window.dispatchEvent(new Event("scroll"));
    expect(shells[0].classList.contains("is-revealed")).toBe(false);
  });

  it("does not reveal on drag, long press, cancel or mouse input", () => {
    vi.useFakeTimers();
    const { shells } = mount();
    const block = shells[0].querySelector<HTMLElement>(
      '[data-visual-id="0"]',
    ) as HTMLElement;

    pointer("pointerdown", block, { x: 0, y: 0 });
    pointer("pointermove", window, { x: 30, y: 0 });
    pointer("pointerup", block, { x: 30, y: 0 });
    expect(shells[0].classList.contains("is-revealed")).toBe(false);

    pointer("pointerdown", block, { x: 0, y: 0 });
    vi.advanceTimersByTime(700);
    pointer("pointerup", block, { x: 0, y: 0 });
    expect(shells[0].classList.contains("is-revealed")).toBe(false);

    pointer("pointerdown", block, { x: 0, y: 0 });
    pointer("pointercancel", window, { x: 0, y: 0 });
    expect(shells[0].classList.contains("is-revealed")).toBe(false);

    pointer("pointerdown", block, { pointerType: "mouse" });
    pointer("pointerup", block, { pointerType: "mouse" });
    expect(shells[0].classList.contains("is-revealed")).toBe(false);
  });

  it("reveals only one block at a time and exposes pending/dialog state", () => {
    const { shells, buttons, onDownloadRequest } = mount();
    const blocks = shells.map((shell) =>
      shell.querySelector<HTMLElement>("[data-visual-id]")!,
    );
    pointer("pointerdown", blocks[0]);
    pointer("pointerup", blocks[0]);
    expect(shells[0].classList.contains("is-revealed")).toBe(true);

    pointer("pointerdown", blocks[1]);
    pointer("pointerup", blocks[1]);
    expect(shells[0].classList.contains("is-revealed")).toBe(false);
    expect(shells[1].classList.contains("is-revealed")).toBe(true);

    controller?.setButtonState(0, "pending");
    expect(buttons[0].classList.contains("is-pending")).toBe(true);
    expect(buttons[0].getAttribute("aria-busy")).toBe("true");
    buttons[0].click();
    expect(onDownloadRequest).not.toHaveBeenCalled();
    controller?.setButtonState(0, "idle");
    expect(buttons[0].classList.contains("is-pending")).toBe(false);
    expect(buttons[0].getAttribute("aria-busy")).toBeNull();
    buttons[0].click();
    expect(onDownloadRequest).toHaveBeenCalledTimes(1);

    controller?.setDialogOpen(1);
    expect(buttons[0].getAttribute("aria-expanded")).toBe("false");
    expect(buttons[1].getAttribute("aria-expanded")).toBe("true");
    expect(shells[1].classList.contains("is-dialog-open")).toBe(true);
    controller?.setDialogOpen(null);
    expect(buttons[1].getAttribute("aria-expanded")).toBe("false");
    expect(shells[1].classList.contains("is-dialog-open")).toBe(false);
  });
});
