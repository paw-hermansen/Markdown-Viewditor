//! The Print flow's preview contract: the preview-PDF path shape and its
//! lifetime (it holds document content and must not outlive the session),
//! and the outcome strings shared across the Rust/TS boundary.
//!
//! The path constants are a cross-language contract with
//! `src/lib/export/print-preview.ts` (which builds the write-once preview
//! names), and the [`PrintOutcome`] values are a contract with its
//! `PrintOutcome` union — the tests below pin both against the TS source.
//! `print_dialog.rs` owns the dialog itself; `open_external.rs` the
//! verified viewer fallback.

/// The print flow's preview-PDF path contract (the file the TS side writes
/// and `commands::print_dialog.rs` hands to the system dialog).
///
/// Every print writes a NEW file — overwriting one fixed path made
/// file-watching PDF viewers reload at compile time — as
/// `<cache dir>/{SUBDIR}/{PREFIX}-<timestamp ms>.pdf`. Keep the pieces in
/// sync with `src/lib/export/print-preview.ts`: the file holds document
/// content and must not outlive the session.
pub struct PreviewPath;

impl PreviewPath {
    /// App-cache subdirectory the previews live in.
    pub const SUBDIR: &'static str = "markdown-viewditor";
    /// File-name prefix of every preview.
    pub const PREFIX: &'static str = "print-preview";
    /// Extension of every preview.
    pub const EXTENSION: &'static str = ".pdf";

    /// The file name for one print's write-once preview (mirrors the TS
    /// side's `${PREVIEW_PREFIX}-${Date.now()}.pdf`). Only the contract
    /// test builds names — the TS side writes them, Rust sweeps them.
    #[allow(dead_code)]
    pub fn file_name(timestamp_ms: u64) -> String {
        format!("{}-{timestamp_ms}{}", Self::PREFIX, Self::EXTENSION)
    }

    /// Whether a directory entry is a print preview (the exit sweep's
    /// predicate).
    pub fn is_preview_file(name: &str) -> bool {
        name.starts_with(Self::PREFIX) && name.ends_with(Self::EXTENSION)
    }
}

/// What happened when the print dialog was handed the preview. A user's
/// deliberate dismissal is an outcome, never an error: cancelling must not
/// trigger the viewer fallback. Serialized as its lowercase string for the
/// frontend's toast mapping (`print-preview.ts`).
///
/// `allow(dead_code)`: each platform reports a subset — Linux/macOS only
/// `Printed`/`Cancelled`, Windows `Opened`/`Fallback`, mobile `Fallback` —
/// so on every target at least one variant is never constructed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
#[allow(dead_code)]
pub enum PrintOutcome {
    /// Printed (or saved) from inside the dialog.
    Printed,
    /// The user dismissed the dialog — nothing else happens.
    Cancelled,
    /// Windows: the dialog has been issued but reports nothing back.
    Opened,
    /// Windows/mobile: no dialog, the PDF went to the system viewer.
    Fallback,
}

#[allow(dead_code)] // only some variants are constructed per platform
impl PrintOutcome {
    /// The exact string this serializes to on the wire.
    pub fn as_str(self) -> &'static str {
        match self {
            PrintOutcome::Printed => "printed",
            PrintOutcome::Cancelled => "cancelled",
            PrintOutcome::Opened => "opened",
            PrintOutcome::Fallback => "fallback",
        }
    }
}

/// Best-effort removal of a finished preview file (see the module docs).
pub(crate) fn delete_preview(path: &str) {
    let _ = std::fs::remove_file(path);
}

/// Remove the Print flow's leftover PDF previews on exit (best-effort).
///
/// Previews live at `<cache dir>/markdown-viewditor/print-preview-*.pdf` —
/// the paths `src/lib/export/print-preview.ts` writes (one write-once file
/// per print, so file-watching PDF viewers never see a mid-session
/// overwrite). Keep [`PreviewPath`] in sync with the TS side: the files
/// hold document content and must not outlive the session.
pub fn sweep_print_preview(app: &tauri::AppHandle) {
    use tauri::Manager;
    let Ok(cache) = app.path().cache_dir() else {
        return;
    };
    sweep_dir(&cache.join(PreviewPath::SUBDIR));
}

/// Remove every preview file in `dir` (the testable core of
/// [`sweep_print_preview`]).
fn sweep_dir(dir: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if PreviewPath::is_preview_file(&name.to_string_lossy()) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The outcome strings are an IPC contract with
    /// `src/lib/export/print-preview.ts` — wire value, `as_str`, and the
    /// TS union's literal must all agree.
    #[test]
    fn print_outcome_strings_match_the_ts_contract() {
        let cases = [
            (PrintOutcome::Printed, "printed"),
            (PrintOutcome::Cancelled, "cancelled"),
            (PrintOutcome::Opened, "opened"),
            (PrintOutcome::Fallback, "fallback"),
        ];
        for (outcome, expected) in cases {
            assert_eq!(outcome.as_str(), expected);
            assert_eq!(
                serde_json::to_string(&outcome).unwrap(),
                format!("\"{expected}\""),
                "{expected:?} must serialize as a bare string"
            );
        }

        let ts = read_print_preview_ts();
        let union_line = ts
            .lines()
            .find(|line| line.contains("export type PrintOutcome"))
            .expect("PrintOutcome union missing from print-preview.ts");
        for (_, expected) in cases {
            assert!(
                union_line.contains(&format!("\"{expected}\"")),
                "{expected:?} missing from the TS PrintOutcome union: {union_line}"
            );
        }
    }

    /// The preview path pieces are an IPC contract with
    /// `src/lib/export/print-preview.ts` — its constants and name shape
    /// must match what the exit sweep looks for.
    #[test]
    fn preview_path_matches_the_ts_contract() {
        assert_eq!(PreviewPath::SUBDIR, "markdown-viewditor");
        assert_eq!(PreviewPath::PREFIX, "print-preview");
        assert_eq!(PreviewPath::EXTENSION, ".pdf");

        let ts = read_print_preview_ts();
        assert!(
            ts.contains(&format!(
                "const PREVIEW_SUBDIR = \"{}\";",
                PreviewPath::SUBDIR
            )),
            "PREVIEW_SUBDIR drifted from PreviewPath::SUBDIR"
        );
        assert!(
            ts.contains(&format!(
                "const PREVIEW_PREFIX = \"{}\";",
                PreviewPath::PREFIX
            )),
            "PREVIEW_PREFIX drifted from PreviewPath::PREFIX"
        );

        // The name the TS side writes is the name the sweep removes.
        let name = PreviewPath::file_name(1_700_000_000_000);
        assert_eq!(name, "print-preview-1700000000000.pdf");
        assert!(PreviewPath::is_preview_file(&name));
        assert!(!PreviewPath::is_preview_file("print-preview.pdf.bak"));
        assert!(!PreviewPath::is_preview_file("other.pdf"));
    }

    #[test]
    fn sweep_dir_removes_only_preview_files() {
        let dir = tempfile::tempdir().unwrap();
        for name in [
            "print-preview-1.pdf",
            "print-preview-2.pdf",
            "print-preview.txt",
            "keep.pdf",
        ] {
            std::fs::write(dir.path().join(name), b"%PDF").unwrap();
        }
        sweep_dir(dir.path());
        let mut left: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, vec!["keep.pdf", "print-preview.txt"]);
    }

    fn read_print_preview_ts() -> String {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../src/lib/export/print-preview.ts");
        std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("cannot read {}: {e}", path.display()))
    }
}
