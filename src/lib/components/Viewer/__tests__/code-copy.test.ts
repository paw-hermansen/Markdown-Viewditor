// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachCodeCopy, type CodeCopyController } from "../code-copy";
import type { CodeBlockSource } from "$lib/utils/code-block-copy";

let controller: CodeCopyController | null = null;

afterEach(() => {
  controller?.destroy();
  controller = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

interface MountOptions {
  html?: string;
  blocks?: CodeBlockSource[];
  copyText?: (source: string) => Promise<void>;
  announce?: (message: string) => void;
  onCopyError?: (block: CodeBlockSource, error: unknown) => void;
}

function mount(options: MountOptions = {}) {
  document.body.innerHTML =
    options.html ??
    `<div id="root">
      <pre data-line="1" data-code-copy="0"><code>x : ℕ</code></pre>
      <pre data-code-copy="1"><code>plain</code></pre>
      <pre><code>raw</code></pre>
    </div>`;
  const root = document.getElementById("root") as HTMLElement;
  const blocks = options.blocks ?? [
    { id: 0, source: "x : Nat", language: "lean4" },
  ];
  const copyText = options.copyText ?? vi.fn().mockResolvedValue(undefined);
  const announce = options.announce ?? vi.fn();
  const onCopyError = options.onCopyError ?? vi.fn();
  controller = attachCodeCopy({
    root,
    blocks,
    copyText,
    announce,
    onCopyError,
  });
  return {
    root,
    blocks,
    copyText,
    announce,
    onCopyError,
    shell: root.querySelector<HTMLElement>(".code-copy-block"),
    button: root.querySelector<HTMLButtonElement>(".code-copy-btn"),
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

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe("code block copy controller", () => {
  it("wraps only marker-matched code blocks and keeps data-line on the pre", () => {
    const { root, shell, button } = mount();
    expect(root.querySelectorAll(".code-copy-block")).toHaveLength(1);
    expect(shell?.dataset.codeCopyBlock).toBe("0");
    const pre = shell?.querySelector<HTMLPreElement>(
      ':scope > pre[data-code-copy="0"]',
    );
    expect(pre?.getAttribute("data-line")).toBe("1");
    expect(button).toBeTruthy();
    expect(button?.tagName).toBe("BUTTON");
    expect(button?.type).toBe("button");
    expect(button?.parentElement).toBe(shell);
    expect(button?.closest("pre")).toBeNull();
    expect(button?.getAttribute("aria-label")).toBe("Copy Lean 4 code");
    expect(button?.title).toBe("Copy Lean 4 code");
    // The uncollected marker and the raw HTML pre stay untouched.
    expect(root.querySelector('pre[data-code-copy="1"]')?.parentElement).toBe(
      root,
    );
    expect(
      root.querySelectorAll(":scope > pre:not([data-code-copy])"),
    ).toHaveLength(1);
  });

  it("restores the original DOM on destroy", () => {
    const { root } = mount();
    controller?.destroy();
    controller = null;
    expect(root.querySelector(".code-copy-block")).toBeNull();
    expect(root.querySelector(".code-copy-btn")).toBeNull();
    expect(root.querySelector(':scope > pre[data-code-copy="0"]')).toBeTruthy();
  });

  it("does not enhance blocks without matching metadata", () => {
    const { root } = mount({
      html: '<div id="root"><pre data-code-copy="7"><code>orphan</code></pre></div>',
      blocks: [],
    });
    expect(root.querySelector(".code-copy-btn")).toBeNull();
    expect(root.querySelector(".code-copy-block")).toBeNull();
  });

  it("copies token source rather than prettified DOM text and resets after Copied", async () => {
    vi.useFakeTimers();
    const { button, copyText, announce } = mount();
    expect(button?.querySelector(".code-copy-label")?.textContent).toBe("");

    button?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(copyText).toHaveBeenCalledWith("x : Nat");
    expect(copyText).not.toHaveBeenCalledWith(
      document.querySelector("code")?.textContent,
    );
    expect(button?.classList.contains("is-copied")).toBe(true);
    expect(button?.querySelector(".code-copy-label")?.textContent).toBe(
      "Copied",
    );
    expect(announce).toHaveBeenCalledWith("Lean 4 code copied");

    await vi.advanceTimersByTimeAsync(1599);
    expect(button?.classList.contains("is-copied")).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(button?.classList.contains("is-copied")).toBe(false);
    expect(button?.querySelector(".code-copy-label")?.textContent).toBe("");
  });

  it("ignores repeated clicks while a clipboard write is pending", async () => {
    let resolveCopy!: () => void;
    const copyText = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCopy = resolve;
        }),
    );
    const announce = vi.fn();
    const { button } = mount({ copyText, announce });

    button?.click();
    button?.click();
    expect(copyText).toHaveBeenCalledTimes(1);
    expect(button?.getAttribute("aria-busy")).toBe("true");
    expect(button?.classList.contains("is-pending")).toBe(true);

    resolveCopy();
    await flush();
    expect(button?.getAttribute("aria-busy")).toBeNull();
    expect(button?.classList.contains("is-pending")).toBe(false);
    expect(button?.classList.contains("is-copied")).toBe(true);
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it("ignores a pending write that settles after the controller is destroyed", async () => {
    let resolveCopy!: () => void;
    const copyText = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCopy = resolve;
        }),
    );
    const announce = vi.fn();
    const onCopyError = vi.fn();
    const { button } = mount({ copyText, announce, onCopyError });

    button?.click();
    controller?.destroy();
    controller = null;
    resolveCopy();
    await flush();

    expect(button?.classList.contains("is-copied")).toBe(false);
    expect(announce).not.toHaveBeenCalled();
    expect(onCopyError).not.toHaveBeenCalled();
  });

  it("shows an error state, reports the failure and allows a retry", async () => {
    vi.useFakeTimers();
    const error = new Error("denied");
    const copyText = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(undefined);
    const announce = vi.fn();
    const onCopyError = vi.fn();
    const { button, blocks } = mount({ copyText, announce, onCopyError });

    button?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(button?.classList.contains("is-error")).toBe(true);
    expect(button?.querySelector(".code-copy-label")?.textContent).toBe(
      "Copy failed",
    );
    expect(onCopyError).toHaveBeenCalledWith(blocks[0], error);
    expect(announce).not.toHaveBeenCalled();

    button?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(copyText).toHaveBeenCalledTimes(2);
    expect(button?.classList.contains("is-error")).toBe(false);
    expect(button?.classList.contains("is-copied")).toBe(true);
    expect(announce).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1600);
    expect(button?.classList.contains("is-copied")).toBe(false);
  });

  it("reveals on a touch tap without copying; a second tap on the button copies", async () => {
    vi.useFakeTimers();
    const { root, shell, button, copyText } = mount();
    const code = root.querySelector("code") as HTMLElement;

    pointer("pointerdown", code, { x: 10, y: 10 });
    pointer("pointerup", code, { x: 11, y: 11 });

    expect(shell?.classList.contains("is-revealed")).toBe(true);
    expect(copyText).not.toHaveBeenCalled();

    pointer("pointerdown", button as HTMLElement, { x: 11, y: 11 });
    pointer("pointerup", button as HTMLElement, { x: 11, y: 11 });
    button?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(copyText).toHaveBeenCalledTimes(1);
    expect(copyText).toHaveBeenCalledWith("x : Nat");
  });

  it("dismisses a revealed chip on a tap outside and on scroll", () => {
    const { root, shell, button } = mount();
    const code = root.querySelector("code") as HTMLElement;

    pointer("pointerdown", code);
    pointer("pointerup", code);
    expect(shell?.classList.contains("is-revealed")).toBe(true);

    pointer("pointerdown", root);
    pointer("pointerup", root);
    expect(shell?.classList.contains("is-revealed")).toBe(false);

    pointer("pointerdown", code);
    pointer("pointerup", code);
    expect(shell?.classList.contains("is-revealed")).toBe(true);

    window.dispatchEvent(new Event("scroll"));
    expect(shell?.classList.contains("is-revealed")).toBe(false);
    expect(button?.classList.contains("is-revealed")).toBe(false);
  });

  it("does not reveal on drag, long press, cancellation or mouse input", () => {
    vi.useFakeTimers();
    const { root, shell, button } = mount();
    const code = root.querySelector("code") as HTMLElement;

    // Drag beyond the tap threshold.
    pointer("pointerdown", code, { x: 0, y: 0 });
    pointer("pointermove", window, { x: 30, y: 0 });
    pointer("pointerup", code, { x: 30, y: 0 });
    expect(shell?.classList.contains("is-revealed")).toBe(false);

    // Long press.
    pointer("pointerdown", code, { x: 0, y: 0 });
    vi.advanceTimersByTime(700);
    pointer("pointerup", code, { x: 0, y: 0 });
    expect(shell?.classList.contains("is-revealed")).toBe(false);

    // Pointer cancel.
    pointer("pointerdown", code, { x: 0, y: 0 });
    pointer("pointercancel", window, { x: 0, y: 0 });
    expect(shell?.classList.contains("is-revealed")).toBe(false);

    // Mouse input never drives touch reveal.
    pointer("pointerdown", code, { pointerType: "mouse" });
    pointer("pointerup", code, { pointerType: "mouse" });
    expect(shell?.classList.contains("is-revealed")).toBe(false);
    expect(button?.classList.contains("is-revealed")).toBe(false);
  });

  it("reveals only one block's chip at a time", () => {
    const { root } = mount({
      html: `<div id="root">
        <pre data-code-copy="0"><code>one</code></pre>
        <pre data-code-copy="1"><code>two</code></pre>
      </div>`,
      blocks: [
        { id: 0, source: "one", language: "" },
        { id: 1, source: "two", language: "" },
      ],
    });
    const shells = Array.from(
      root.querySelectorAll<HTMLElement>(".code-copy-block"),
    );
    const codes = Array.from(root.querySelectorAll<HTMLElement>("code"));

    pointer("pointerdown", codes[0]);
    pointer("pointerup", codes[0]);
    expect(shells[0].classList.contains("is-revealed")).toBe(true);
    expect(shells[1].classList.contains("is-revealed")).toBe(false);

    pointer("pointerdown", codes[1]);
    pointer("pointerup", codes[1]);
    expect(shells[0].classList.contains("is-revealed")).toBe(false);
    expect(shells[1].classList.contains("is-revealed")).toBe(true);
  });
});
