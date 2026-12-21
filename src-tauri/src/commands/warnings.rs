//! The app-wide "latest warnings" log: non-fatal export/print warnings and
//! failed operations (print/export failures, file open/read/save failures,
//! files not found at startup) of the last 24 hours, kept so nothing is lost
//! to an expired toast.
//!
//! **Single owner, many mirrors.** The log lives here (one `Mutex`, one
//! file), never in a window: the frontend store
//! (`src/lib/stores/warnings-log.svelte.ts`) mirrors what this module
//! broadcasts. Every mutation saves the store and emits
//! [`CHANGED_EVENT`] with an authoritative `{rev, entries}` snapshot to
//! *all* windows — the mutating one included — so every window's ⚠
//! indicator (and its Clear / per-row dismiss) takes effect everywhere at
//! once and no window can diverge or resurrect another's cleared entries.
//! The `rev` counter lets mirrors drop a stale snapshot that lost an IPC
//! race against a newer one.
//!
//! Persistence keeps the exact `warnings.json` shape the frontend's
//! plugin store wrote before Rust owned the log (`{"entries": [...]}`),
//! so existing entries survive the move. Entries are pruned to 24 h on
//! load and on insert, capped at [`MAX_ENTRIES`] (newest first).
//!
//! Test coverage: the state machine (ids, prune, cap, wire shape) is pure
//! and pinned in `mod tests` below; the multi-window contract is pinned by
//! `testing/TEST-PLAN.md` row 7.15/7.15b.
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreBuilder;

/// Same file the frontend's `warnings-log` store used — same shape too.
const STORE_FILE: &str = "warnings.json";
const STORE_KEY: &str = "entries";
const MAX_AGE_MS: i64 = 24 * 60 * 60 * 1000;
const MAX_ENTRIES: usize = 50;
/// Every window mirrors this event's {@link WarningLogSnapshot} payload.
const CHANGED_EVENT: &str = "warnings-changed";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WarningKind {
    Warning,
    Error,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WarningLogEntry {
    pub id: u32,
    /// Epoch milliseconds.
    pub at: i64,
    /// The document's file name, when there is one.
    pub file_name: Option<String>,
    /// What produced the entry: "Print", "Export PDF", "Read", "Save",
    /// "Open at startup", …
    pub action: String,
    /// "warning" = degraded output; "error" = the operation failed.
    pub kind: WarningKind,
    /// The individual warning/error lines.
    pub warnings: Vec<String>,
    /// Export output path, when the operation produced a file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saved_path: Option<String>,
}

/// What a caller records (`record_warning`'s payload). Id and timestamp
/// are assigned here — one clock, one counter, whatever window records.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NewWarningEvent {
    #[serde(default)]
    pub file_name: Option<String>,
    pub action: String,
    pub kind: WarningKind,
    pub warnings: Vec<String>,
    #[serde(default)]
    pub saved_path: Option<String>,
}

/// The authoritative log state a window mirrors. `rev` increases on every
/// real change so mirrors can drop snapshots that arrive out of order.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct WarningLogSnapshot {
    pub rev: u64,
    pub entries: Vec<WarningLogEntry>,
}

#[derive(Default, Debug)]
pub struct WarningsState {
    pub entries: Vec<WarningLogEntry>,
    pub next_id: u32,
    pub rev: u64,
}

impl WarningsState {
    /// Drop entries older than 24 h and cap the log at [`MAX_ENTRIES`]
    /// (the caller keeps `entries` newest-first, so the tail is the oldest).
    fn prune(&mut self, now: i64) {
        let cutoff = now - MAX_AGE_MS;
        self.entries.retain(|e| e.at >= cutoff);
        if self.entries.len() > MAX_ENTRIES {
            self.entries.truncate(MAX_ENTRIES);
        }
    }

    /// Append one event (newest first). Events without warnings are not
    /// entries and do not bump the revision.
    pub fn record(&mut self, event: NewWarningEvent, now: i64) {
        if event.warnings.is_empty() {
            return;
        }
        self.next_id += 1;
        self.entries.insert(
            0,
            WarningLogEntry {
                id: self.next_id,
                at: now,
                file_name: event.file_name,
                action: event.action,
                kind: event.kind,
                warnings: event.warnings,
                saved_path: event.saved_path,
            },
        );
        self.prune(now);
        self.rev += 1;
    }

    /// Dismiss one entry by id (any window may dismiss any entry). An
    /// unknown id is a no-op — the entry is already gone somewhere else.
    pub fn remove(&mut self, id: u32) {
        let before = self.entries.len();
        self.entries.retain(|e| e.id != id);
        if self.entries.len() != before {
            self.rev += 1;
        }
    }

    /// Empty the log (the indicator disappears with it).
    pub fn clear(&mut self) {
        if !self.entries.is_empty() {
            self.entries.clear();
            self.rev += 1;
        }
    }

    pub fn snapshot(&self) -> WarningLogSnapshot {
        WarningLogSnapshot {
            rev: self.rev,
            entries: self.entries.clone(),
        }
    }
}

/// The managed log state. One per app — that is the whole point.
#[derive(Default)]
pub struct WarningsLog(pub Mutex<WarningsState>);

/// A lock that survives a panic on another thread instead of poisoning
/// the log forever (same contract as `window.rs`'s state locks).
fn lock(log: &WarningsLog) -> MutexGuard<'_, WarningsState> {
    log.0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Read the persisted entries (`{"entries": [...]}` — the pre-Rust shape).
fn load_entries(app: &AppHandle) -> Vec<WarningLogEntry> {
    let Ok(store) = StoreBuilder::new(app, STORE_FILE).build() else {
        return Vec::new();
    };
    store
        .get(STORE_KEY)
        .and_then(|value| serde_json::from_value::<Vec<WarningLogEntry>>(value).ok())
        .unwrap_or_default()
}

fn persist_entries(app: &AppHandle, entries: &[WarningLogEntry]) {
    if let Ok(store) = StoreBuilder::new(app, STORE_FILE).build() {
        if let Ok(value) = serde_json::to_value(entries) {
            store.set(STORE_KEY.to_string(), value);
            let _ = store.save();
        }
    }
}

/// Load the persisted log at startup (call once from `setup`, after the
/// 1.7.x state migration — opening a store file before it migrates reads
/// the wrong folder). Prunes stale entries so they stop being written.
pub fn init(app: &AppHandle) {
    let entries = load_entries(app);
    let log = app.state::<WarningsLog>();
    let mut state = lock(&log);
    state.next_id = entries.iter().map(|e| e.id).max().unwrap_or(0);
    state.entries = entries;
    let before = state.entries.len();
    state.prune(now_ms());
    if state.entries.len() != before {
        persist_entries(app, &state.entries);
    }
}

/// Run one mutation and ship its snapshot: persist and emit under the
/// lock so the broadcast order matches the mutation order, then return
/// the snapshot to the mutating window (same content, one IPC sooner).
fn mutate(
    app: &AppHandle,
    log: &WarningsLog,
    change: impl FnOnce(&mut WarningsState),
) -> WarningLogSnapshot {
    let mut state = lock(log);
    change(&mut state);
    let snapshot = state.snapshot();
    persist_entries(app, &snapshot.entries);
    let _ = app.emit(CHANGED_EVENT, &snapshot);
    snapshot
}

/// The current snapshot for a window that starts late (or reloads).
#[tauri::command]
pub fn list_warnings(log: tauri::State<WarningsLog>) -> WarningLogSnapshot {
    lock(&log).snapshot()
}

/// Append one event to the shared log (newest first).
#[tauri::command]
pub fn record_warning(
    app: AppHandle,
    log: tauri::State<WarningsLog>,
    event: NewWarningEvent,
) -> WarningLogSnapshot {
    let now = now_ms();
    mutate(&app, &log, |state| state.record(event, now))
}

/// Dismiss one entry by id, wherever it was recorded.
#[tauri::command]
pub fn remove_warning(
    app: AppHandle,
    log: tauri::State<WarningsLog>,
    id: u32,
) -> WarningLogSnapshot {
    mutate(&app, &log, |state| state.remove(id))
}

/// Empty the shared log in every window at once.
#[tauri::command]
pub fn clear_warnings(app: AppHandle, log: tauri::State<WarningsLog>) -> WarningLogSnapshot {
    mutate(&app, &log, WarningsState::clear)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_760_000_000_000;
    const HOUR: i64 = 60 * 60 * 1000;

    fn event(action: &str, warnings: &[&str]) -> NewWarningEvent {
        NewWarningEvent {
            file_name: Some("doc.md".to_string()),
            action: action.to_string(),
            kind: WarningKind::Warning,
            warnings: warnings.iter().map(|w| w.to_string()).collect(),
            saved_path: None,
        }
    }

    #[test]
    fn record_keeps_newest_first_with_increasing_ids() {
        let mut state = WarningsState::default();
        state.record(event("Print", &["a", "b"]), NOW);
        state.record(event("Export ODT", &["c"]), NOW + 1);
        let entries = &state.entries;
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].action, "Export ODT");
        assert_eq!(entries[1].warnings, vec!["a", "b"]);
        assert_eq!(entries[1].kind, WarningKind::Warning);
        assert_eq!(entries[1].file_name.as_deref(), Some("doc.md"));
        assert!(entries[1].id < entries[0].id);
    }

    #[test]
    fn record_without_warnings_is_not_an_entry() {
        let mut state = WarningsState::default();
        state.record(event("Print", &[]), NOW);
        assert!(state.entries.is_empty());
        assert_eq!(state.rev, 0);
    }

    #[test]
    fn prune_drops_entries_older_than_24_hours() {
        let mut state = WarningsState::default();
        state.record(event("Old", &["w"]), NOW - 25 * HOUR);
        state.record(event("Fresh", &["w"]), NOW - 2 * HOUR);
        state.record(event("Newest", &["w"]), NOW);
        assert_eq!(
            state
                .entries
                .iter()
                .map(|e| e.action.as_str())
                .collect::<Vec<_>>(),
            vec!["Newest", "Fresh"]
        );
    }

    #[test]
    fn caps_the_log_at_50_newest_entries() {
        let mut state = WarningsState::default();
        for i in 0..60 {
            state.record(event(&format!("E{i}"), &["w"]), NOW + i as i64);
        }
        assert_eq!(state.entries.len(), 50);
        assert_eq!(state.entries[0].action, "E59");
        assert_eq!(state.entries[49].action, "E10");
    }

    #[test]
    fn remove_dismisses_one_entry_and_ignores_unknown_ids() {
        let mut state = WarningsState::default();
        state.record(event("Print", &["w"]), NOW);
        let id = state.entries[0].id;
        state.remove(id);
        assert!(state.entries.is_empty());
        let rev = state.rev;
        state.remove(id);
        assert_eq!(state.rev, rev, "an already-gone entry changes nothing");
    }

    #[test]
    fn clear_empties_the_log() {
        let mut state = WarningsState::default();
        state.record(event("Print", &["w"]), NOW);
        state.clear();
        assert!(state.entries.is_empty());
    }

    #[test]
    fn wire_shape_matches_the_frontend_mirror() {
        let mut state = WarningsState::default();
        state.record(
            NewWarningEvent {
                file_name: None,
                action: "Export PDF".to_string(),
                kind: WarningKind::Error,
                warnings: vec!["e".to_string()],
                saved_path: Some("/tmp/out.pdf".to_string()),
            },
            NOW,
        );
        let snapshot = serde_json::to_value(state.snapshot()).unwrap();
        let entry = &snapshot["entries"][0];
        assert_eq!(entry["kind"], "error");
        assert_eq!(entry["fileName"], serde_json::Value::Null);
        assert_eq!(entry["savedPath"], "/tmp/out.pdf");
        assert_eq!(entry["at"], NOW);
        assert!(snapshot["rev"].is_number());
        // And the pre-Rust `warnings.json` shape (plain entries) parses.
        let legacy: Vec<WarningLogEntry> =
            serde_json::from_value(snapshot["entries"].clone()).unwrap();
        assert_eq!(legacy, state.entries);
    }
}
