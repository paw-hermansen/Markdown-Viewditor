//! The print contract's verified viewer fallback (plan
//! `.opencode/plans/print-system-dialog.md` §3): open the PDF with the
//! system's default handler and *observe* the launch. Windows and mobile
//! only — Linux/macOS never fall back (a missing dialog is an honest
//! failure with the preview deleted, see `print_dialog.rs`).
//!
//! The grace-window launch check: launchers fail fast (`xdg-open` exits
//! 2..4 in well under a second when no handler is registered or the launch
//! breaks) while one that survived the window has usually `exec`'d the
//! viewer and is waiting on its UI — survival is the "launched" signal.

use crate::commands::preview::PrintOutcome;
use crate::error::AppError;

/// How long a launcher may run before its survival counts as success.
#[allow(dead_code)] // viewer-fallback policy is Windows/mobile-only
const OPEN_GRACE: std::time::Duration = std::time::Duration::from_secs(3);

/// The viewer fallback of the print contract (plan §3, "checked fallback
/// open") — **Windows and mobile only**: the print dialog there is
/// viewer-based (or absent on mobile), so handing the PDF to the system
/// handler is in-kind, not an improvisation.
///
/// Opens `path` with the system's default application and *observes* the
/// launch: success may only be claimed when the launch was confirmed.
/// Returns [`PrintOutcome::Fallback`] on success; on failure the error
/// names where the PDF is (Windows keeps the preview for exactly that).
#[allow(dead_code)] // used by the windows and mobile platform modules only
pub(crate) async fn fallback_open(path: &str) -> Result<PrintOutcome, AppError> {
    match open_checked(path).await {
        Ok(()) => Ok(PrintOutcome::Fallback),
        Err(cause) => Err(AppError::Unsupported(format!(
            "Couldn't open a PDF viewer — the PDF is at {path} ({cause})"
        ))),
    }
}

/// One launch probe for every platform: the desktop grace-window wait,
/// or the detached best-effort launch on mobile (no result to observe).
#[allow(dead_code)] // see `fallback_open`
async fn open_checked(path: &str) -> Result<(), String> {
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    {
        use std::sync::mpsc;

        // `open::that` blocks until the launcher exits (and `xdg-open` may
        // `exec` the viewer), so it runs on its own thread while we wait with
        // the grace window off the async workers.
        let (tx, rx) = mpsc::channel::<std::io::Result<()>>();
        let owned = path.to_string();
        std::thread::spawn(move || {
            let _ = tx.send(open::that(&owned));
        });

        let waited = tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(OPEN_GRACE))
            .await
            .map_err(|_| "the open never completed".to_string())?;
        classify_open_wait(waited)
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        // Mobile: no launch result to observe — best-effort, as before.
        open::that_detached(path).map_err(|e| format!("no viewer opened the file: {e}"))
    }
}

/// Map the grace-window wait to the result the fallback may claim (pure —
/// unit-tested below). A waiter still running at the deadline counts as
/// *opened*: launchers fail fast or stay alive on the viewer. Silence
/// beats a success claim: a waiter that died without reporting is a
/// failure.
#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
#[allow(dead_code)] // see `fallback_open`
fn classify_open_wait(
    waited: Result<Result<(), std::io::Error>, std::sync::mpsc::RecvTimeoutError>,
) -> Result<(), String> {
    use std::sync::mpsc::RecvTimeoutError;
    match waited {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(format!("no viewer opened the file: {e}")),
        Err(RecvTimeoutError::Timeout) => Ok(()),
        Err(RecvTimeoutError::Disconnected) => Err("the open did not complete".to_string()),
    }
}

#[cfg(all(
    test,
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
mod tests {
    use std::sync::mpsc::RecvTimeoutError;

    use super::classify_open_wait;

    #[test]
    fn launcher_reported_success_is_opened() {
        assert_eq!(classify_open_wait(Ok(Ok(()))), Ok(()));
    }

    #[test]
    fn launcher_reported_failure_is_a_failure_with_cause() {
        let err = std::io::Error::new(std::io::ErrorKind::NotFound, "no handler");
        let result = classify_open_wait(Ok(Err(err)));
        assert!(result.unwrap_err().contains("no handler"));
    }

    #[test]
    fn launcher_alive_past_the_grace_window_counts_as_opened() {
        // Launchers fail fast or wait on the viewer (xdg-open may exec it);
        // survival past the deadline is the "launched" signal.
        assert_eq!(classify_open_wait(Err(RecvTimeoutError::Timeout)), Ok(()));
    }

    #[test]
    fn waiter_died_without_reporting_is_a_failure() {
        // Silence beats a success claim nothing backs.
        assert!(classify_open_wait(Err(RecvTimeoutError::Disconnected)).is_err());
    }
}
