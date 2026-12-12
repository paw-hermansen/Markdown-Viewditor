use std::collections::BTreeMap;
use std::sync::{Mutex as StdMutex, MutexGuard};
use std::time::Duration;

use tauri::Manager;

use crate::error::AppError;
use crate::state::{WindowState, WindowInfo, WindowRegistry};

// ── Window registry (what is open where) ───────────────────────────────────

/// One row of `list_windows`: the window label plus the title the window
/// reported (its active tab's name), for the tab context menu's
/// "Move/Copy to Window" submenus.
#[derive(Clone, Debug, serde::Serialize)]
pub struct WindowEntry {
    pub label: String,
    pub title: String,
}

/// Update what `label` shows. Paths are canonicalized here so
/// [`window_for_path`] can compare them against canonical OS-open paths with
/// a plain string match, whatever spelling the dialogs produced.
#[tauri::command]
pub fn report_tabs(
    registry: tauri::State<WindowRegistry>,
    label: String,
    title: String,
    paths: Vec<String>,
) {
    let entry = WindowInfo {
        title,
        paths: crate::commands::file::canonicalize_paths(paths),
    };
    registry
        .0
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .insert(label, entry);
}

/// Windows currently open, `main` first, then by label. Entries whose
/// window no longer exists are skipped — the registry never needs explicit
/// cleanup, a stale entry simply stops matching.
#[tauri::command]
pub fn list_windows(
    app: tauri::AppHandle,
    registry: tauri::State<WindowRegistry>,
) -> Vec<WindowEntry> {
    let live: std::collections::BTreeSet<String> =
        app.webview_windows().keys().cloned().collect();
    let guard = registry.0.lock().unwrap_or_else(|p| p.into_inner());
    let mut out: Vec<WindowEntry> = guard
        .iter()
        .filter(|(label, _)| live.contains(*label))
        .map(|(label, info)| WindowEntry {
            label: label.clone(),
            title: info.title.clone(),
        })
        .collect();
    out.sort_by(|a, b| {
        let key = |e: &WindowEntry| (e.label != "main", e.label.clone());
        key(a).cmp(&key(b))
    });
    out
}

/// The label of the window that already shows `path` (canonical), if any.
/// Internal — the frontend dedupes within its own window; this serves the
/// OS-open routing in `lib.rs`.
pub fn window_for_path(registry: &WindowRegistry, path: &str) -> Option<String> {
    let guard = registry.0.lock().unwrap_or_else(|p| p.into_inner());
    guard
        .iter()
        .find(|(_, info)| info.paths.iter().any(|p| p == path))
        .map(|(label, _)| label.clone())
}

/// How long the window has to be left alone before its geometry is written.
const DEBOUNCE: Duration = Duration::from_millis(500);

/// Debounce bookkeeping for the window-state write. Deliberately free of
/// Tauri types so the timing rules can be tested on their own.
#[derive(Default)]
struct DebounceState {
    /// Bumped on every observed change.
    generation: u64,
    /// The generation the running timer is waiting out.
    armed_for: u64,
    /// A trailing timer thread is running.
    armed: bool,
    /// The last generation written to the store.
    written: u64,
}

/// What a trailing timer should do once `DEBOUNCE` has elapsed.
enum Elapsed {
    /// The window has settled — write the state.
    Write,
    /// Changes arrived while waiting; wait again for them.
    WaitLonger,
    /// Nothing is owed; someone else already wrote it.
    NothingOwed,
}

impl DebounceState {
    /// Record an outstanding change. Returns `true` when the caller must
    /// start a trailing timer, `false` when one is already running and will
    /// pick this change up.
    fn note_change(&mut self) -> bool {
        self.generation += 1;
        if self.armed {
            false
        } else {
            self.armed = true;
            self.armed_for = self.generation;
            true
        }
    }

    /// A trailing timer has waited out `DEBOUNCE`.
    fn on_elapsed(&mut self) -> Elapsed {
        if self.armed_for != self.generation {
            // Changes came in while we waited. They are newer than what we
            // would write now, so wait again instead of persisting a state
            // that is already stale.
            self.armed_for = self.generation;
            return Elapsed::WaitLonger;
        }
        self.armed = false;
        if self.written == self.generation {
            Elapsed::NothingOwed
        } else {
            self.written = self.generation;
            Elapsed::Write
        }
    }

    /// Take the pending write, if any — for a shutdown path that cannot wait
    /// out the trailing timer.
    fn take_pending(&mut self) -> bool {
        if self.written == self.generation {
            false
        } else {
            self.written = self.generation;
            true
        }
    }
}

/// Per-window debounce bookkeeping, keyed by window label: interleaved
/// move/resize events of two windows must not lose each other's geometry.
static DEBOUNCE_STATES: StdMutex<BTreeMap<String, DebounceState>> = StdMutex::new(BTreeMap::new());

/// A lock that survives a panic on another thread instead of poisoning the
/// window-state save forever.
fn lock_states() -> MutexGuard<'static, BTreeMap<String, DebounceState>> {
    DEBOUNCE_STATES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Store key for a window's persisted geometry. `main` additionally keeps
/// the legacy `"windowState"` key in sync (downgrade safety — see the
/// migration contract in .opencode/plans/multi-window.md).
fn state_key(label: &str) -> String {
    format!("windowState:{label}")
}

fn persist_window_state(window: &tauri::WebviewWindow) {
    let app = window.app_handle();
    if let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) {
        let is_maximized = window.is_maximized().unwrap_or(false);
        let state = WindowState {
            x: position.x as f64,
            y: position.y as f64,
            width: size.width as f64,
            height: size.height as f64,
            maximized: is_maximized,
        };
        let Ok(value) = serde_json::to_value(&state) else {
            return;
        };
        if let Ok(store) = tauri_plugin_store::StoreBuilder::new(app, "window-state.json").build() {
            store.set(state_key(window.label()), value.clone());
            if window.label() == "main" {
                store.set("windowState", value);
            }
            let _ = store.save();
        }
    }
}

/// The persisted geometry of `label`, if any. `main` falls back to the
/// legacy `"windowState"` key so pre-multi-window state keeps restoring.
pub fn read_window_state(app: &tauri::AppHandle, label: &str) -> Option<WindowState> {
    let store = tauri_plugin_store::StoreBuilder::new(app, "window-state.json")
        .build()
        .ok()?;
    let value = store
        .get(state_key(label))
        .or_else(|| {
            (label == "main")
                .then(|| store.get("windowState"))
                .flatten()
        })?;
    serde_json::from_value::<WindowState>(value).ok()
}

/// The persisted geometry of `label` for the frontend, which passes it to
/// `new WebviewWindow(label, …)` when restoring a window at startup.
#[tauri::command]
pub fn window_geometry(app: tauri::AppHandle, label: String) -> Option<WindowState> {
    read_window_state(&app, &label)
}

/// Persist the calling window's geometry (explicit save on the exit path).
#[tauri::command]
pub async fn save_window_state(window: tauri::WebviewWindow) -> Result<(), AppError> {
    persist_window_state(&window);
    Ok(())
}

/// Destroy the calling window. `destroy()` skips the normal exit path, so
/// settle this window's geometry first.
#[tauri::command]
pub fn force_close_window(window: tauri::WebviewWindow) {
    flush_window_state_for(window.app_handle(), window.label());
    let _ = window.destroy();
}

/// Quit the whole app from the Quit All flow. Sessions are untouched —
/// every window's session is persisted continuously — and the
/// `RunEvent::Exit` handler flushes the window geometries and sweeps the
/// print preview on the way out.
#[tauri::command]
pub fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

/// Persist the window geometry once the window has been left alone for
/// {@link DEBOUNCE}.
///
/// This is a trailing debounce, not a "save at most every 500 ms" throttle:
/// every change is eventually written, and the *last* one — the final
/// position after a drag — is written too. A throttle drops everything in
/// the tail of a burst and the window never comes back where it was left.
/// The bookkeeping is per window label, so two windows being dragged at
/// (nearly) the same time cannot drop each other's tail.
pub fn save_window_state_debounced(app: &tauri::AppHandle, label: &str) {
    let start_timer = {
        let mut states = lock_states();
        states.entry(label.to_string()).or_default().note_change()
    };
    if !start_timer {
        return;
    }
    let app = app.clone();
    let label = label.to_string();
    std::thread::spawn(move || loop {
        std::thread::sleep(DEBOUNCE);
        // Take the decision under the lock, then drop it before writing —
        // persisting does file I/O and must not block other callers.
        let outcome = lock_states()
            .entry(label.clone())
            .or_default()
            .on_elapsed();
        match outcome {
            Elapsed::Write => {
                if let Some(window) = app.get_webview_window(&label) {
                    persist_window_state(&window);
                }
                break;
            }
            Elapsed::WaitLonger => continue,
            Elapsed::NothingOwed => break,
        }
    });
}

/// Write any pending window-state change immediately. Used on the shutdown
/// paths, where waiting out the trailing timer would lose the final
/// geometry. Covers every tracked window.
pub fn flush_window_state(app: &tauri::AppHandle) {
    let labels: Vec<String> = {
        let mut states = lock_states();
        states
            .iter_mut()
            .filter_map(|(label, state)| state.take_pending().then(|| label.clone()))
            .collect()
    };
    for label in labels {
        if let Some(window) = app.get_webview_window(&label) {
            persist_window_state(&window);
        }
    }
}

/// Settle one window's pending geometry (its close path — the window still
/// exists at this point).
pub fn flush_window_state_for(app: &tauri::AppHandle, label: &str) {
    let pending = {
        let mut states = lock_states();
        states.entry(label.to_string()).or_default().take_pending()
    };
    if pending {
        if let Some(window) = app.get_webview_window(label) {
            persist_window_state(&window);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_change_arms_a_timer_and_bursts_do_not() {
        let mut state = DebounceState::default();
        // The first change in a burst arms the trailing timer...
        assert!(state.note_change());
        // ...and the rest of the burst rides along with it.
        assert!(!state.note_change());
        assert!(!state.note_change());
    }

    #[test]
    fn writes_once_the_window_settles() {
        let mut state = DebounceState::default();
        state.note_change();
        assert!(matches!(state.on_elapsed(), Elapsed::Write));
        // And there is nothing left to do afterwards.
        assert!(matches!(state.on_elapsed(), Elapsed::NothingOwed));
    }

    #[test]
    fn the_last_change_of_a_burst_is_written() {
        // The bug this guards: a burst of move/resize events, with the final
        // one landing inside the wait window, used to be dropped entirely —
        // the throttle wrote the first event and discarded the rest, so the
        // window never came back where it was left.
        let mut state = DebounceState::default();
        state.note_change();
        state.note_change();
        state.note_change(); // the final drag event

        // The first wait sees that the state moved on, so it waits again
        // rather than writing something already stale...
        assert!(matches!(state.on_elapsed(), Elapsed::WaitLonger));
        // ...and the next one settles and writes the final geometry.
        assert!(matches!(state.on_elapsed(), Elapsed::Write));
    }

    #[test]
    fn a_burst_that_keeps_going_keeps_waiting() {
        let mut state = DebounceState::default();
        state.note_change();
        for _ in 0..5 {
            // Each change lands while the timer is waiting out its interval,
            // so the write is held back for it rather than firing early.
            state.note_change();
            assert!(matches!(state.on_elapsed(), Elapsed::WaitLonger));
        }
        assert!(matches!(state.on_elapsed(), Elapsed::Write));
    }

    #[test]
    fn flush_reports_only_unwritten_changes() {
        let mut state = DebounceState::default();
        // Nothing has happened yet: nothing to flush.
        assert!(!state.take_pending());

        state.note_change();
        state.note_change();
        assert!(state.take_pending());
        // Already written — a second flush (exit after force-close) is a no-op.
        assert!(!state.take_pending());
    }

    #[test]
    fn flush_then_timer_does_not_write_twice() {
        let mut state = DebounceState::default();
        state.note_change();
        assert!(state.take_pending());
        // The trailing timer still runs, but finds nothing owed.
        assert!(matches!(state.on_elapsed(), Elapsed::NothingOwed));
    }

    #[test]
    fn flush_picks_up_changes_that_came_after_it() {
        let mut state = DebounceState::default();
        state.note_change();
        assert!(state.take_pending());
        state.note_change();
        assert!(state.take_pending());
    }

    #[test]
    fn state_keys_are_per_window_with_main_the_legacy_mirror() {
        // The legacy `"windowState"` key stays main's mirror (downgrade
        // safety); every window otherwise owns `windowState:<label>`.
        assert_eq!(state_key("main"), "windowState:main");
        assert_eq!(state_key("doc-1"), "windowState:doc-1");
    }

    #[test]
    fn two_windows_debounce_independently() {
        // Interleaved move/resize events of two windows must not share one
        // trailing timer: each window's final geometry has to be written.
        let mut main = DebounceState::default();
        let mut doc = DebounceState::default();
        assert!(main.note_change());
        assert!(doc.note_change()); // the second window arms its OWN timer
        assert!(!main.note_change());
        assert!(!doc.note_change());

        // Each timer waits out its own burst...
        assert!(matches!(main.on_elapsed(), Elapsed::WaitLonger));
        assert!(matches!(doc.on_elapsed(), Elapsed::WaitLonger));
        // ...and both windows' final geometry is written, separately.
        assert!(matches!(main.on_elapsed(), Elapsed::Write));
        assert!(matches!(doc.on_elapsed(), Elapsed::Write));
    }
}
