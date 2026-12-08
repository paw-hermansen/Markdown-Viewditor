import { describe, expect, it, vi } from "vitest";

import { createFindReveal, type FindRevealHooks } from "$lib/utils/find-reveal";

function harness(waitForRender?: () => Promise<void>) {
  const calls: string[] = [];
  let settle: (() => void) | undefined;
  const hooks: FindRevealHooks<{ from: number; to: number }> = {
    revealEditor: (m) => calls.push(`editor:${m.from}`),
    revealViewer: () => calls.push("viewer"),
    waitForRender:
      waitForRender ??
      ((): Promise<void> => {
        return new Promise<void>((resolve) => {
          settle = resolve;
        });
      }),
    pauseSync: () => calls.push("pause"),
    resumeSync: () => calls.push("resume"),
    timeoutMs: 50,
  };
  return { calls, hooks, settleRender: () => settle?.() };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createFindReveal", () => {
  it("reveals the editor at once and the viewer after the render settles", async () => {
    const { calls, hooks, settleRender } = harness();
    const reveal = createFindReveal(hooks);

    reveal({ from: 5, to: 8 });
    expect(calls).toEqual(["pause", "editor:5"]);

    settleRender();
    await flush();
    expect(calls).toEqual(["pause", "editor:5", "viewer", "resume"]);
  });

  it("reveals immediately when nothing is rendering", async () => {
    const { calls, hooks } = harness(() => Promise.resolve());
    const reveal = createFindReveal(hooks);

    reveal({ from: 1, to: 2 });
    await flush();
    expect(calls).toEqual(["pause", "editor:1", "viewer", "resume"]);
  });

  it("lets a newer reveal supersede an in-flight one", async () => {
    const { calls, hooks, settleRender } = harness();
    const reveal = createFindReveal(hooks);

    reveal({ from: 5, to: 8 });
    reveal({ from: 20, to: 23 });
    settleRender(); // only the newest waiter resolves
    await flush();

    expect(calls).toEqual([
      "pause",
      "editor:5",
      "pause",
      "editor:20",
      "viewer",
      "resume",
    ]);
    expect(calls.filter((c) => c === "viewer")).toHaveLength(1);
    expect(calls.filter((c) => c === "resume")).toHaveLength(1);
  });

  it("falls back to revealing when the render never settles", async () => {
    vi.useFakeTimers();
    try {
      const { calls, hooks } = harness(() => new Promise<void>(() => {}));
      const reveal = createFindReveal(hooks);

      reveal({ from: 5, to: 8 });
      await vi.advanceTimersByTimeAsync(100);
      expect(calls).toEqual(["pause", "editor:5", "viewer", "resume"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
