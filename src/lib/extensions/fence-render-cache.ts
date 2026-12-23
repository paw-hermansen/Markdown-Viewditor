/**
 * The shared fence pre-render cache contract (Mermaid, Vega-Lite).
 *
 * `renderFence` must return synchronously but both engines render
 * asynchronously, so each extension's `preRenderBlocks` fills a cache first
 * and the fence renderer is a lookup. That flow is identical across the two
 * extensions (vega-lite's renderer used to be a near-copy of mermaid's), so
 * the mechanics live here once:
 *
 *   - a serialized pre-render **queue** ({@link FenceRenderCache.enqueue}) —
 *     overlapping passes run strictly one after another;
 *   - the **cache** itself, keyed by the extension's own key;
 *   - the **app-theme snapshot** taken once per render into the markdown-it
 *     env ({@link snapshotAppTheme}), so the pre-render pass and the fence
 *     renderer can never disagree on the cache key when a theme change
 *     lands mid-render;
 *   - **load-failure poisoning** — a failed engine load marks the rest of
 *     the pass with the extension's poison entry instead of retrying per
 *     fence;
 *   - the **heavy-work hook** ({@link reportHeavyRenderWork}): cache-missing
 *     fences are counted and reported BEFORE any render runs, so the viewer
 *     can raise its "Rendering…" overlay above the heavy cases (a
 *     theme/directive change misses every fence at once).
 *
 * The extensions keep their own key shape, cache-value type, per-fence error
 * mapping, and engine cleanup — those are passed in per task.
 */
import { getAppTheme, type AppThemeInfo } from "$lib/utils/diagram-colors";
import type { MarkdownRenderEnv } from "./types";

/**
 * Env key for the render's heavy-work reporter (`RenderOptions.
 * onHeavyRenderWork` in markdown-render.ts).
 */
export const HEAVY_RENDER_WORK_ENV_KEY = "onHeavyRenderWork";

/**
 * Report `pendingWork` units of pre-render work (the number of
 * cache-missing fences about to be rendered) to the render's heavy-work
 * reporter, if it registered one. Callers report only for non-empty passes:
 * a re-render of cached fences is not heavy work.
 */
export function reportHeavyRenderWork(
  env: MarkdownRenderEnv | undefined,
  pendingWork: number,
): void {
  env?.onHeavyRenderWork?.(pendingWork);
}

/**
 * Take the render's app-theme snapshot and park it in `env` under `envKey`.
 * Called once, synchronously, at the start of a pre-render pass — the
 * snapshot must be the one the pass actually renders with even when the
 * app theme changes while earlier passes are still queued.
 */
export function snapshotAppTheme(
  env: MarkdownRenderEnv | undefined,
  envKey: string,
): AppThemeInfo {
  const appTheme = getAppTheme();
  if (env) env[envKey] = appTheme;
  return appTheme;
}

/**
 * The pre-render pass's app-theme snapshot from `env` (see
 * {@link snapshotAppTheme}), or `undefined` when no pass parked one.
 */
export function appThemeSnapshotFromEnv(
  env: MarkdownRenderEnv | Record<string, unknown> | undefined,
  envKey: string,
): AppThemeInfo | undefined {
  return env?.[envKey] as AppThemeInfo | undefined;
}

/** One cache-missing fence a pre-render pass fills. */
export interface FenceRenderTask<V, L> {
  /** Cache key for this fence's entry. */
  key: string;
  /**
   * Render and return the entry. Runs only after the engine load
   * succeeded, with the load handle passed through. Failures are per-fence:
   * they cache {@link failedEntry} and the pass continues.
   */
  render: (loaded: L) => Promise<V>;
  /** Entry cached when `render` throws. */
  failedEntry: (err: unknown) => V;
  /** Engine cleanup scoped to this fence after a failed render. */
  cleanupAfterFailure?: () => void;
  /** Optional error reporting for a failed render (load failures always log). */
  logRenderFailure?: (err: unknown) => void;
}

export interface FenceRenderCache<V, L> {
  has(key: string): boolean;
  get(key: string): V | undefined;
  set(key: string, value: V): void;
  clear(): void;
  /**
   * Chain a pre-render pass onto this cache's serialized queue: overlapping
   * passes run strictly one after another, and a failed pass never poisons
   * the queue.
   */
  enqueue(run: () => Promise<void>): Promise<void>;
  /**
   * Fill the cache-missing `tasks`, strictly one fence after another (the
   * engines are synchronous CPU on the one JS thread — JS-level
   * concurrency has no async gaps to overlap). Reports the pending count
   * to the heavy-work hook first, loads the engine once per pass (a load
   * failure poisons the rest of the pass with `loadFailureEntry`), and
   * degrades individual render failures per fence.
   */
  runPass(args: {
    env: MarkdownRenderEnv | undefined;
    tasks: Array<FenceRenderTask<V, L>>;
    load: () => Promise<L>;
  }): Promise<void>;
}

/**
 * Create one extension's fence-render cache. `logLabel` prefixes engine
 * error logs (`"[mermaid]"`, `"[vega-lite]"`); `loadFailureEntry` is the
 * value cached for a fence (and the rest of the pass) when the engine chunk
 * itself failed to load.
 */
export function createFenceRenderCache<V, L>(config: {
  logLabel: string;
  loadFailureEntry: V;
}): FenceRenderCache<V, L> {
  const cache = new Map<string, V>();
  let queue: Promise<void> = Promise.resolve();

  return {
    has: (key) => cache.has(key),
    get: (key) => cache.get(key),
    set: (key, value) => void cache.set(key, value),
    clear: () => cache.clear(),
    enqueue(run) {
      const queuedPass = queue.then(run);
      queue = queuedPass.catch(() => undefined);
      return queuedPass;
    },
    async runPass({ env, tasks, load }) {
      if (tasks.length > 0) {
        reportHeavyRenderWork(env, tasks.length);
      }
      let loaded: L | undefined;
      let loadedOk = false;
      let loadFailed = false;
      for (const task of tasks) {
        if (loadFailed) {
          cache.set(task.key, config.loadFailureEntry);
          continue;
        }
        try {
          // Load inside the guarded region on purpose: a failed chunk load
          // lands in the error block below and poisons the rest of the pass.
          if (!loadedOk) {
            loaded = await load();
            loadedOk = true;
          }
          cache.set(task.key, await task.render(loaded as L));
        } catch (err) {
          task.cleanupAfterFailure?.();
          if (!loadedOk) {
            loadFailed = true;
            console.error(`${config.logLabel} Load error:`, err);
          } else {
            task.logRenderFailure?.(err);
          }
          cache.set(task.key, task.failedEntry(err));
        }
      }
    },
  };
}
