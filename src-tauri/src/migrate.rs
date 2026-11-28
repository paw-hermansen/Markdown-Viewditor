//! One-time migration of persisted state from the legacy
//! `com.github.paw-hermansen.markdown-viewditor` identifier directories to the
//! current `io.github.paw-hermansen.markdown-viewditor` ones.
//!
//! All persisted state lives in the app *data* directory (`appDataDir`):
//!
//! - `settings.json` (incl. open tabs and recent files) and
//!   `window-state.json`, written via `tauri-plugin-store`, which resolves
//!   store files against `BaseDirectory::AppData`,
//! - `themes/` — user-created theme CSS (`src/lib/utils/user-themes.ts`).
//!
//! Releases up to 1.7.x kept `themes/` in the app *config* directory
//! (`appConfigDir`, `~/.config/<id>` on Linux), and every OS derives these
//! directories from the bundle identifier, so renaming the identifier in 1.8.0
//! would orphan that state. This module closes the gap on first start:
//!
//! - every legacy state location (and any leftover from the unreleased dev
//!   builds under the current identifier's config dir) is **copied** into the
//!   current app data dir,
//! - webview cache locations keep their own roots and are copied to their
//!   new-identifier sibling,
//! - each migrated-from folder gets an [`MARKER_FILE`] marker explaining that
//!   it is no longer used and may be deleted.
//!
//! The migration is deliberately conservative:
//!
//! - **copy only** — it never moves, overwrites or deletes anything. Existing
//!   entries in the *target* win over the source copy: the target may hold
//!   live state newer than the pre-migration copy (and at migration time it
//!   holds the webview's freshly created caches).
//! - **exactly once per folder** — the [`MARKER_FILE`] marker doubles as the
//!   done-latch. A folder without a marker is migrated; a folder with one (or
//!   a missing folder) is skipped entirely. The marker is only written after
//!   the folder's content copied successfully, so an interrupted migration
//!   (disk full, permissions) retries on the next start. Because the latch
//!   keeps old state from resurrecting, the user can delete the new data
//!   directory by hand to reset the app to its defaults.
//!
//! The migration is keyed to the *environment*, not to the install channel:
//! host installs, Snap (`~/snap/...`) and MSIX (virtualized `LocalCache`) each
//! migrate their own state root. It must run before any store file is opened,
//! so it is called as the first statement of the `setup` hook.
//!
//! # Removing this module
//!
//! Once every supported release postdates 1.8.0 (say, after a year or two),
//! the migration can be deleted wholesale: remove this file, the
//! `mod migrate;` declaration, and the `migrate::migrate(app);` call in
//! `src-tauri/src/lib.rs`. Nothing else references this module.

use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use tauri::Manager;

/// The identifier used by releases up to and including 1.7.x.
pub const LEGACY_IDENTIFIER: &str = "com.github.paw-hermansen.markdown-viewditor";

/// Marker file written into a migrated-from folder. Its presence means "this
/// folder has been migrated; the app does not read it anymore". It is treated
/// as reserved and is never copied to the target.
const MARKER_FILE: &str = "OBSOLETE.txt";

/// Outcome of a per-folder migration attempt.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum DirMigration {
    /// The folder's content was copied and the marker was written.
    Copied,
    /// The marker is present: already migrated, folder is dead to the app.
    AlreadyMigrated,
    /// The source folder does not exist.
    NotNeeded,
    /// Some entries could not be copied (kind conflicts, I/O errors), so no
    /// marker was written and the migration will retry on the next start.
    Incomplete,
}

/// Replace the trailing identifier component of a Tauri-resolved app
/// directory with the legacy identifier. Tauri appends the identifier to the
/// platform base directory on every OS (`dirs::<kind>()/<identifier>`), so
/// the legacy directory is always the sibling of the current one.
fn legacy_sibling(current: &Path) -> Option<PathBuf> {
    current
        .parent()
        .map(|parent| parent.join(LEGACY_IDENTIFIER))
}

/// Compute the `(source → target)` directory copies for the migration.
///
/// `data_dir`/`config_dir` are the Tauri-resolved app data and config dirs;
/// `cache_like` lists roots whose content stays where it is (webview caches)
/// and which only need the identifier renamed in place. Duplicate pairs and
/// self-moves are dropped: on macOS and Windows the config, data and local
/// data dirs all resolve to the same directory.
fn migration_pairs(
    data_dir: Option<PathBuf>,
    config_dir: Option<PathBuf>,
    cache_like: Vec<PathBuf>,
) -> Vec<(PathBuf, PathBuf)> {
    let mut candidates: Vec<(PathBuf, PathBuf)> = Vec::new();

    if let Some(data) = data_dir {
        // 1.7.x state: stores (all OSes) and themes (macOS/Windows, where the
        // config dir *is* the data dir).
        if let Some(old) = legacy_sibling(&data) {
            candidates.push((old, data.clone()));
        }
        if let Some(config) = config_dir {
            if config != data {
                // 1.7.x themes on Linux, and theme leftovers from the
                // unreleased dev builds that ran with the new identifier but
                // the old layout. Both are state and belong in the data dir.
                if let Some(old) = legacy_sibling(&config) {
                    candidates.push((old, data.clone()));
                }
                candidates.push((config, data));
            }
        }
    }

    for current in cache_like {
        if let Some(old) = legacy_sibling(&current) {
            candidates.push((old, current));
        }
    }

    let mut seen = BTreeSet::new();
    candidates.retain(|pair| pair.0 != pair.1 && seen.insert(pair.clone()));
    candidates
}

/// Copy `src` into `dst` wholesale. Only used for subtrees the target does
/// not have at all, so there is nothing to collide with.
fn copy_dir_recursive(src: &Path, dst: &Path) -> io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let from = entry.path();
        let target = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir_recursive(&from, &target)?;
        } else {
            fs::copy(&from, &target)?;
        }
    }
    Ok(())
}

/// Copy the entries of `src` that `dst` does not have yet.
///
/// The target wins all conflicts: it may hold live state newer than the
/// pre-migration copy, and it already holds the webview's fresh caches when
/// this runs. Nothing is ever moved, overwritten or deleted, so a failed or
/// partial copy loses nothing and simply retries on the next start.
/// [`MARKER_FILE`] at the source root is skipped — it belongs to the
/// migration, not to the app's state.
///
/// Per-entry failures are logged and collected in `failures` so one
/// unreadable file cannot block the rest of the folder; the caller withholds
/// the marker while any failure remains.
fn copy_missing_recursive(
    src: &Path,
    dst: &Path,
    at_root: bool,
    failures: &mut Vec<PathBuf>,
) -> io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let from = entry.path();
        let name = entry.file_name();
        if at_root && name == OsStr::new(MARKER_FILE) {
            continue;
        }
        let is_dir = entry.file_type()?.is_dir();
        let target = dst.join(&name);

        if target.exists() {
            if is_dir == target.is_dir() {
                if is_dir {
                    if let Err(err) = copy_missing_recursive(&from, &target, false, failures) {
                        eprintln!("migrate: could not read {}: {err}", from.display());
                        failures.push(from);
                    }
                }
                // Existing files in the target win; nothing to do.
            } else {
                // A file/directory conflict cannot be resolved without
                // destroying target content, which this migration never does.
                eprintln!(
                    "migrate: kind conflict, not copying {} onto {}",
                    from.display(),
                    target.display()
                );
                failures.push(from);
            }
            continue;
        }

        let result = if is_dir {
            copy_dir_recursive(&from, &target)
        } else {
            fs::copy(&from, &target).map(|_| ())
        };
        if let Err(err) = result {
            eprintln!("migrate: could not copy {}: {err}", from.display());
            failures.push(from);
        }
    }
    Ok(())
}

/// Write the "this folder is obsolete" marker. Called only after a fully
/// successful copy, so the marker doubles as the migration's done-latch: its
/// presence stops any future migration attempt for that folder.
fn write_marker(old: &Path, new: &Path) -> io::Result<()> {
    let content = format!(
        "This folder is no longer used by Markdown Viewditor.\n\n\
         Its contents were copied to:\n    {}\n\n\
         You can safely delete this folder.\n",
        new.display()
    );
    fs::write(old.join(MARKER_FILE), content)
}

/// Migrate one source folder to its target, exactly once.
pub(crate) fn migrate_dir(old: &Path, new: &Path) -> io::Result<DirMigration> {
    if !old.is_dir() {
        return Ok(DirMigration::NotNeeded);
    }
    if old.join(MARKER_FILE).is_file() {
        return Ok(DirMigration::AlreadyMigrated);
    }

    let mut failures = Vec::new();
    copy_missing_recursive(old, new, true, &mut failures)?;
    if !failures.is_empty() {
        return Ok(DirMigration::Incomplete);
    }
    write_marker(old, new)?;
    Ok(DirMigration::Copied)
}

/// Migrate persisted state away from [`LEGACY_IDENTIFIER`].
///
/// Called as the first statement of the `setup` hook, before the
/// `window-state.json` store is opened and before the frontend loads.
pub fn migrate(app: &tauri::App) {
    let paths = app.path();

    // WKWebView's website data directory lives outside the Tauri dirs
    // (~/Library/WebKit/<identifier>), so it cannot be derived from the
    // resolved paths above.
    #[cfg(target_os = "macos")]
    let webkit = match (paths.home_dir(), paths.app_config_dir()) {
        (Ok(home), Ok(config)) => config
            .file_name()
            .map(|current_id| home.join("Library").join("WebKit").join(current_id)),
        _ => None,
    };
    #[cfg(not(target_os = "macos"))]
    let webkit: Option<PathBuf> = None;

    let cache_like: Vec<PathBuf> = [paths.app_local_data_dir(), paths.app_cache_dir()]
        .into_iter()
        .flatten()
        .chain(webkit)
        .collect();

    let pairs = migration_pairs(
        paths.app_data_dir().ok(),
        paths.app_config_dir().ok(),
        cache_like,
    );

    for (old, new) in pairs {
        match migrate_dir(&old, &new) {
            Ok(DirMigration::Copied) => {
                eprintln!(
                    "migrate: copied {} to {} (old folder marked obsolete)",
                    old.display(),
                    new.display()
                );
            }
            Ok(DirMigration::Incomplete) => {
                eprintln!(
                    "migrate: incomplete copy of {}, will retry on the next start",
                    old.display()
                );
            }
            Ok(DirMigration::AlreadyMigrated) | Ok(DirMigration::NotNeeded) => {}
            Err(err) => {
                eprintln!(
                    "migrate: could not migrate {} to {}: {err}",
                    old.display(),
                    new.display()
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    const NEW_ID: &str = "io.github.paw-hermansen.markdown-viewditor";

    #[test]
    fn legacy_sibling_replaces_trailing_component() {
        let current = PathBuf::from("/home/u/.local/share").join(NEW_ID);
        assert_eq!(
            legacy_sibling(&current).unwrap(),
            PathBuf::from("/home/u/.local/share").join(LEGACY_IDENTIFIER)
        );
    }

    #[test]
    fn migration_pairs_route_all_state_to_the_data_dir() {
        // Linux-shaped layout: distinct config/data/cache roots. The local
        // data dir resolves to the data dir and must not duplicate the copy.
        let data = PathBuf::from("/home/u/.local/share/NEW");
        let config = PathBuf::from("/home/u/.config/NEW");
        let cache = PathBuf::from("/home/u/.cache/NEW");
        let pairs = migration_pairs(
            Some(data.clone()),
            Some(config.clone()),
            vec![data.clone(), cache.clone()],
        );
        assert_eq!(
            pairs,
            vec![
                (
                    PathBuf::from("/home/u/.local/share").join(LEGACY_IDENTIFIER),
                    data.clone()
                ),
                (
                    PathBuf::from("/home/u/.config").join(LEGACY_IDENTIFIER),
                    data.clone()
                ),
                (config, data),
                (
                    PathBuf::from("/home/u/.cache").join(LEGACY_IDENTIFIER),
                    cache
                ),
            ]
        );
    }

    #[test]
    fn migration_pairs_dedupes_coinciding_roots() {
        // macOS/Windows-shaped layout: config == data == local data. One
        // state copy plus the platform's cache root; no self-moves.
        let common = PathBuf::from("/home/u/Library/Application Support/NEW");
        let cache = PathBuf::from("/home/u/Library/Caches/NEW");
        let pairs = migration_pairs(
            Some(common.clone()),
            Some(common.clone()),
            vec![common.clone(), cache.clone()],
        );
        assert_eq!(
            pairs,
            vec![
                (
                    PathBuf::from("/home/u/Library/Application Support").join(LEGACY_IDENTIFIER),
                    common
                ),
                (
                    PathBuf::from("/home/u/Library/Caches").join(LEGACY_IDENTIFIER),
                    cache
                ),
            ]
        );
    }

    #[test]
    fn migrate_dir_copies_and_marks_source() {
        let root = tempdir().unwrap();
        let old = root.path().join(LEGACY_IDENTIFIER);
        let new = root.path().join(NEW_ID);
        fs::create_dir_all(old.join("themes")).unwrap();
        fs::write(old.join("settings.json"), "real state").unwrap();
        fs::write(old.join("themes").join("custom.css"), "body{}").unwrap();

        assert_eq!(migrate_dir(&old, &new).unwrap(), DirMigration::Copied);

        // Everything is in the new location…
        assert_eq!(
            fs::read_to_string(new.join("settings.json")).unwrap(),
            "real state"
        );
        assert!(new.join("themes").join("custom.css").is_file());
        // …and the source folder is fully intact.
        assert_eq!(
            fs::read_to_string(old.join("settings.json")).unwrap(),
            "real state"
        );
        assert!(old.join("themes").join("custom.css").is_file());
        // The marker explains the folder is dead — and is not copied over.
        assert!(old.join(MARKER_FILE).is_file());
        assert!(!new.join(MARKER_FILE).exists());
    }

    #[test]
    fn migrate_dir_never_overwrites_the_target() {
        let root = tempdir().unwrap();
        let old = root.path().join(LEGACY_IDENTIFIER);
        let new = root.path().join(NEW_ID);
        fs::create_dir_all(old.join("themes")).unwrap();
        fs::write(old.join("settings.json"), "stale").unwrap();
        fs::write(old.join("themes").join("shared.css"), "old").unwrap();
        fs::write(old.join("themes").join("old-only.css"), "old only").unwrap();
        fs::create_dir_all(new.join("themes")).unwrap();
        fs::write(new.join("settings.json"), "live").unwrap();
        fs::write(new.join("themes").join("shared.css"), "new").unwrap();

        assert_eq!(migrate_dir(&old, &new).unwrap(), DirMigration::Copied);

        // The target wins every conflict…
        assert_eq!(
            fs::read_to_string(new.join("settings.json")).unwrap(),
            "live"
        );
        assert_eq!(
            fs::read_to_string(new.join("themes").join("shared.css")).unwrap(),
            "new"
        );
        // …while missing entries are filled in from the source.
        assert!(new.join("themes").join("old-only.css").is_file());
        // The source keeps its (stale) copies and gains the marker.
        assert_eq!(
            fs::read_to_string(old.join("settings.json")).unwrap(),
            "stale"
        );
        assert!(old.join(MARKER_FILE).is_file());
    }

    #[test]
    fn migrate_dir_migrates_each_folder_only_once() {
        let root = tempdir().unwrap();
        let old = root.path().join(LEGACY_IDENTIFIER);
        let new = root.path().join(NEW_ID);
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("settings.json"), "real state").unwrap();

        assert_eq!(migrate_dir(&old, &new).unwrap(), DirMigration::Copied);

        // The user changes state after the migration and adds a file to the
        // old folder: the marker latches the folder shut — the app's live
        // state in the target is never replaced by the stale copy, and the
        // old folder is ignored from now on. (This also means deleting the
        // target by hand resets the app to defaults instead of resurrecting
        // old state.)
        fs::write(old.join("settings.json"), "changed after migration").unwrap();
        fs::write(old.join("late.css"), "late").unwrap();

        assert_eq!(
            migrate_dir(&old, &new).unwrap(),
            DirMigration::AlreadyMigrated
        );
        assert_eq!(
            fs::read_to_string(new.join("settings.json")).unwrap(),
            "real state"
        );
        assert!(!new.join("late.css").exists());
        assert!(!new.join(MARKER_FILE).exists());
    }

    #[test]
    fn migrate_dir_noop_without_source() {
        let root = tempdir().unwrap();
        let old = root.path().join(LEGACY_IDENTIFIER);
        let new = root.path().join(NEW_ID);

        assert_eq!(migrate_dir(&old, &new).unwrap(), DirMigration::NotNeeded);
        assert!(!new.exists());
    }

    #[test]
    fn migrate_dir_withholds_marker_when_copy_fails() {
        let root = tempdir().unwrap();
        let old = root.path().join(LEGACY_IDENTIFIER);
        let new = root.path().join(NEW_ID);
        fs::create_dir_all(old.join("sub")).unwrap();
        fs::write(old.join("sub").join("file.css"), "body{}").unwrap();
        // `new/sub` is a file where the source has a directory: the conflict
        // cannot be resolved without destroying target content.
        fs::create_dir_all(&new).unwrap();
        fs::write(new.join("sub"), "not a directory").unwrap();

        assert_eq!(migrate_dir(&old, &new).unwrap(), DirMigration::Incomplete);

        // No marker → the migration retries; and nothing was destroyed.
        assert!(!old.join(MARKER_FILE).exists());
        assert!(old.join("sub").join("file.css").is_file());
        assert!(new.join("sub").is_file());
    }
}
