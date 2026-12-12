/**
 * Reveal choreography for app-wide find: panes scroll to the active match
 * only after the Viewer's pending render has settled.
 *
 * Why: a content change (Replace) schedules a debounced re-render that
 * rebuilds the viewer DOM and re-lays-out the content. Revealing before
 * that rebuild lets it clamp the scroll away from the match — the view
 * "changes unexpectedly" and the next match is not on screen. So the editor
 * reveals immediately (its layout settles synchronously) and the viewer
 * reveal runs once `waitForRender()` resolves — which covers both a render
 * already in flight and one still inside its debounce.
 *
 * Scroll-sync is paused for the whole window: its line-based propagation
 * would otherwise drag one pane off the match the other just centered.
 * Rapid navigation supersedes earlier reveals (generation guard).
 */
export interface FindRevealHooks<T extends FindMatchLike> {
  /** Scroll and select the match in the editor. */
  revealEditor(match: T): void;
  /** Scroll the painted match into view in the Viewer. */
  revealViewer(): void;
  /** Resolves when the Viewer's pending render has committed (idle: now). */
  waitForRender(): Promise<void>;
  pauseSync(): void;
  resumeSync(): void;
  /** Bound for `waitForRender`, so a hidden pane cannot stall a reveal. */
  timeoutMs?: number;
}

/** The only match field the choreography needs. */
export interface FindMatchLike {
  from: number;
  to: number;
}

export function createFindReveal<T extends FindMatchLike>(
  hooks: FindRevealHooks<T>,
): (match: T) => void {
  let generation = 0;
  return function reveal(match: T): void {
    const gen = ++generation;
    hooks.pauseSync();
    hooks.revealEditor(match);
    void (async () => {
      try {
        await Promise.race([
          hooks.waitForRender(),
          new Promise<void>((resolve) =>
            setTimeout(resolve, hooks.timeoutMs ?? 300),
          ),
        ]);
        if (gen !== generation) return;
        hooks.revealViewer();
      } finally {
        if (gen === generation) hooks.resumeSync();
      }
    })();
  };
}
