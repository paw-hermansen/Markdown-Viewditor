//! `print_pdf` — hand a generated PDF to the system print dialog.
//!
//! The Print button compiles the typeset PDF (`commands/typst_export.rs`)
//! and then calls this instead of opening the PDF viewer. Per platform
//! (plan: `.opencode/plans/print-system-dialog.md`):
//!
//! - **Linux** (§5): `org.freedesktop.portal.Print.Print` via `ashpd` — the
//!   desktop's own print dialog, spooled through CUPS. The fd-based call is
//!   the Flatpak/Snap-safe shape.
//! - **macOS** (§6): PDFKit — `PDFDocument.printOperationForPrintInfo:…`
//!   driven through `NSPrintOperation` + `NSPrintPanel` (never the
//!   synchronous `runOperation`, which deadlocks the run loop — the retired
//!   webview print stack learned this; see git `64f5efd^`).
//! - **Windows** (§7): The PDF viewer's own `window.print()` (Chromium print preview) in a
//!   small visible print window, with a navigation-success load guard. No
//!   dialog-close signal exists for PDF documents (the viewer's async
//!   `window.print()` override returns immediately and Chromium never
//!   fires `afterprint` on PDF pages), so the window is deliberately kept
//!   open after the dialog — the preview and reprint surface — and its
//!   close button deletes the preview. Never signal from the page with a
//!   web message — wry's IPC handler panics on messages from `file://`
//!   documents (wry#1255).
//! - **Everything else** (Android/iOS): `AppError::Unsupported` — the
//!   frontend falls back to opening the PDF in the system viewer.
//!
//! Fallback contract (plan §3): Linux/macOS **never** fall back — a dialog
//! that cannot be shown (or a failed operation) returns
//! `AppError::Unsupported` carrying the cause, and the frontend shows it
//! as an honest warning. Windows and mobile fall back to the system
//! viewer ([`OUTCOME_FALLBACK`]) because their dialog is viewer-based (or
//! absent on mobile) — in-kind, not an improvisation. A user's deliberate
//! *cancellation* is not a failure: it is returned as the
//! [`OUTCOME_CANCELLED`] outcome and never errors.
//!
//! Preview-file lifetime (plan §3): the preview PDF the caller compiled
//! must not outlive its usefulness. Linux/macOS delete it on *every*
//! terminal state (the warning must not reference it — Export as PDF is
//! the way to keep a file). Windows keeps it after a failure (the viewer
//! fallback opens it) and its print window's close deletes it; mobile
//! keeps it for the opened viewer. `sweep_print_preview` on exit is the
//! backstop for everything else.

use crate::error::AppError;

/// Outcomes the frontend maps to its toast (or no-op) copy. A user's
/// deliberate dismissal is an outcome, never an error: cancelling the
/// dialog must not trigger the viewer fallback (plan §3).
///
/// `allow(dead_code)`: each platform reports a subset — Linux/macOS only
/// `"printed"`/`"cancelled"`, Windows `"opened"`/`"fallback"`, mobile
/// `"fallback"` — so on every target at least one is unused.
#[allow(dead_code)]
pub const OUTCOME_PRINTED: &str = "printed";
#[allow(dead_code)]
pub const OUTCOME_CANCELLED: &str = "cancelled";
#[allow(dead_code)]
pub const OUTCOME_OPENED: &str = "opened";
#[allow(dead_code)]
pub const OUTCOME_FALLBACK: &str = "fallback";

/// Hand the PDF at `path` to the system print dialog.
///
/// Returns [`OUTCOME_PRINTED`] (printed or saved from inside the dialog),
/// [`OUTCOME_CANCELLED`] (the user dismissed the dialog — nothing else
/// happens), [`OUTCOME_OPENED`] (Windows: the dialog has been issued but
/// reports nothing back) or [`OUTCOME_FALLBACK`] (Windows/mobile: no
/// dialog, the PDF was handed to the system viewer instead). Resolves
/// when the dialog interaction completes on Linux/macOS; on Windows the
/// API is fire-and-forget and the command resolves once the dialog has
/// opened (plan §3, "IPC shape").
///
/// On Linux/macOS there is **no** viewer fallback (plan §3): when the
/// dialog cannot be shown this returns `AppError::Unsupported` carrying
/// the cause — an honest warning — with the preview deleted and nothing
/// opened (the user can Export as PDF). Windows and mobile fall back to
/// the system viewer because the dialog there is viewer-based (or absent
/// on mobile) — in-kind, not an improvisation. User cancellation never
/// errors and never falls back.
#[tauri::command]
pub async fn print_pdf(
    app: tauri::AppHandle,
    parent: tauri::WebviewWindow,
    path: String,
) -> Result<String, AppError> {
    // `parent` is the calling window: dialogs attach to it (they must not
    // be tied to "main" — printing works from every document window).
    //
    // A missing file is a caller error on every platform — fail before any
    // dialog so the warning toast is truthful.
    std::fs::File::open(&path).map_err(AppError::Io)?;
    platform::print_pdf(&app, &parent, &path).await
}

/// Best-effort removal of a finished preview file (see the module docs).
fn delete_preview(path: &str) {
    let _ = std::fs::remove_file(path);
}

/// How long a launcher may run before its survival counts as success.
/// Launchers fail fast — `xdg-open` exits 2..4 in well under a second when
/// no handler is registered or the launch breaks — while one that outlived
/// this window has usually `exec`'d the viewer and is waiting on its UI.
#[allow(dead_code)] // viewer-fallback policy (below) is Windows/mobile-only
const OPEN_GRACE: std::time::Duration = std::time::Duration::from_secs(3);

/// The viewer fallback of the print contract (plan §3, "checked fallback
/// open") — **Windows and mobile only**: the print dialog there is
/// viewer-based (or absent on mobile), so handing the PDF to the system
/// handler is in-kind, not an improvisation. Linux/macOS never fall back —
/// a missing dialog is an honest failure with the preview deleted.
///
/// Opens `path` with the system's default application and *observes* the
/// launch: success may only be claimed when the launch was confirmed.
/// Returns [`OUTCOME_FALLBACK`] on success; on failure the error names
/// where the PDF is (Windows keeps the preview for exactly that).
#[allow(dead_code)] // used by the windows and mobile platform modules only
async fn fallback_open(path: &str) -> Result<String, AppError> {
    match open_checked(path).await {
        Ok(()) => Ok(OUTCOME_FALLBACK.to_string()),
        Err(cause) => Err(AppError::Unsupported(format!(
            "Couldn't open a PDF viewer — the PDF is at {path} ({cause})"
        ))),
    }
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
#[allow(dead_code)] // see `fallback_open`
async fn open_checked(path: &str) -> Result<(), String> {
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
        Err(RecvTimeoutError::Disconnected) => {
            Err("the open did not complete".to_string())
        }
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
#[allow(dead_code)] // see `fallback_open`
async fn open_checked(path: &str) -> Result<(), String> {
    // Mobile: no launch result to observe — best-effort, as before.
    open::that_detached(path).map_err(|e| format!("no viewer opened the file: {e}"))
}

#[cfg(target_os = "linux")]
mod platform {
    use std::os::fd::AsFd;

    use ashpd::desktop::print::{PrintOptions, PrintProxy};
    use ashpd::WindowIdentifier;

    use super::{delete_preview, OUTCOME_CANCELLED, OUTCOME_PRINTED};
    use crate::error::AppError;

    pub async fn print_pdf(
        _app: &tauri::AppHandle,
        parent: &tauri::WebviewWindow,
        path: &str,
    ) -> Result<String, AppError> {
        let outcome = print_pdf_inner(parent, path).await;
        // Linux policy (plan §3): no viewer fallback — a failed dialog is
        // an honest warning, and every terminal state removes the preview
        // (nothing else will read it; the warning must not reference it).
        delete_preview(path);
        outcome
    }

    async fn print_pdf_inner(
        parent: &tauri::WebviewWindow,
        path: &str,
    ) -> Result<String, AppError> {
        let proxy = PrintProxy::new().await.map_err(unavailable)?;

        let file = std::fs::File::open(path).map_err(AppError::Io)?;
        // No `PreparePrint` token: the portal shows the dialog *and* spools
        // the already-typeset document with the user's settings — the PDF
        // must never be re-laid-out from returned settings. The `await`
        // spans the whole dialog: ashpd resolves the request future when
        // the portal's Response signal arrives (printed / print-to-file /
        // cancelled).
        let outcome = proxy
            .print(
                parent_window(parent).as_ref(),
                "Print",
                &file.as_fd(),
                PrintOptions::default().set_modal(true),
            )
            .await
            .and_then(|request| request.response());
        match outcome {
            Ok(()) => Ok(OUTCOME_PRINTED.to_string()),
            // Cancel is the user's decision, not a dialog failure: no
            // fallback and no viewer — the caller shows nothing.
            Err(e) if is_user_dismissal(&e) => Ok(OUTCOME_CANCELLED.to_string()),
            Err(e) => Err(unavailable(e)),
        }
    }

    /// A user's deliberate dismissal of the dialog. Never mapped to
    /// "dialog unavailable": cancelling must not open the PDF in the
    /// viewer (plan §3). `ResponseError::Other` ("something else
    /// happened") is deliberately *not* dismissal — a portal that cannot
    /// say what happened does not get to claim the user cancelled.
    fn is_user_dismissal(e: &ashpd::Error) -> bool {
        use ashpd::desktop::ResponseError;
        use ashpd::{Error, PortalError};

        matches!(
            e,
            Error::Response(ResponseError::Cancelled)
                | Error::Portal(PortalError::Cancelled(_))
                | Error::Portal(PortalError::WindowDestroyed(_))
        )
    }

    /// Parent-window identifier so the portal dialog attaches to the
    /// calling window. Best-effort: a detached dialog is acceptable, failing
    /// the print over it is not.
    ///
    /// X11 only: the xid converts synchronously (`from_xid`). On Wayland
    /// the identifier needs the xdg-foreign export dance
    /// (`WindowIdentifier::from_wayland_raw`), whose future holds raw
    /// pointers and is therefore `!Send` — it cannot run inside a Tauri
    /// command future. The portal dialog is a separate process's window
    /// anyway; without an identifier it just loses the transient stacking
    /// hint.
    fn parent_window(parent: &tauri::WebviewWindow) -> Option<WindowIdentifier> {
        use raw_window_handle::{HasWindowHandle, RawWindowHandle};

        match parent.window_handle().ok()?.as_raw() {
            RawWindowHandle::Xlib(h) => Some(WindowIdentifier::from_xid(h.window)),
            RawWindowHandle::Xcb(h) => Some(WindowIdentifier::from_xid(h.window.get().into())),
            _ => None,
        }
    }

    fn unavailable(e: ashpd::Error) -> AppError {
        AppError::Unsupported(format!("print dialog unavailable: {e}"))
    }

    #[cfg(test)]
    mod tests {
        use ashpd::desktop::ResponseError;
        use ashpd::{Error, PortalError};

        use super::is_user_dismissal;

        #[test]
        fn cancelled_response_is_user_dismissal() {
            assert!(is_user_dismissal(&Error::Response(
                ResponseError::Cancelled
            )));
        }

        #[test]
        fn cancelled_portal_errors_are_user_dismissal() {
            assert!(is_user_dismissal(&Error::Portal(PortalError::Cancelled(
                "user".into()
            ))));
            assert!(is_user_dismissal(&Error::Portal(
                PortalError::WindowDestroyed("window gone".into())
            )));
        }

        #[test]
        fn ambiguous_or_infrastructure_errors_are_not_user_dismissal() {
            // "something else happened" does not get to claim the user
            // cancelled — it falls back to the viewer like any failure.
            assert!(!is_user_dismissal(&Error::Response(
                ResponseError::Other
            )));
            assert!(!is_user_dismissal(&Error::Portal(PortalError::Failed(
                "spooler jammed".into()
            ))));
            assert!(!is_user_dismissal(&Error::Portal(PortalError::NotFound(
                "no such printer".into()
            ))));
            assert!(!is_user_dismissal(&Error::PortalNotFound(
                ashpd::zbus::names::OwnedInterfaceName::try_from(
                    "org.freedesktop.portal.Print",
                )
                .unwrap()
            )));
        }
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::c_void;
    use std::sync::mpsc;

    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, NSObject};
    use objc2::{define_class, sel, AnyThread, DefinedClass, MainThreadMarker};
    use objc2_app_kit::{
        NSPrintCancelJob, NSPrintInfo, NSPrintOperation, NSPrintPanel, NSPrintPanelOptions,
        NSPrintingPaginationMode, NSWindow,
    };
    use objc2_foundation::{NSObjectProtocol, NSSize, NSString, NSURL};
    use objc2_pdf_kit::{PDFDisplayBox, PDFDocument, PDFPrintScalingMode};
    use tauri::Manager;

    use super::{delete_preview, OUTCOME_CANCELLED, OUTCOME_PRINTED};
    use crate::error::AppError;

    /// A4 sheet in points — the fallback paper size when the document's
    /// first page cannot be read (the export geometry contract is A4).
    const A4_WIDTH_PT: f64 = 210.0 / 25.4 * 72.0;
    const A4_HEIGHT_PT: f64 = 297.0 / 25.4 * 72.0;

    /// What the print operation ended in. `success` alone cannot tell the
    /// user's cancel from a spool failure — the panel's job disposition
    /// can (see the delegate).
    enum PrintOutcome {
        Printed,
        Cancelled,
    }

    /// Completion delegate for the print operation. AppKit sends
    /// `printOperationDidRun:success:contextInfo:` exactly once when the
    /// operation finishes (printed, saved as PDF from the panel, or
    /// cancelled); the result travels to `print_pdf` through the channel.
    pub struct PrintRunDelegateIvars {
        sender: mpsc::Sender<Result<PrintOutcome, String>>,
    }

    define_class!(
        // SAFETY: NSObject imposes no subclassing requirements, and the type
        // implements no Drop.
        #[unsafe(super(NSObject))]
        #[ivars = PrintRunDelegateIvars]
        struct PrintRunDelegate;

        unsafe impl NSObjectProtocol for PrintRunDelegate {}

        impl PrintRunDelegate {
            #[unsafe(method(printOperationDidRun:success:contextInfo:))]
            fn print_operation_did_run(
                &self,
                operation: *mut AnyObject,
                success: bool,
                _context_info: *mut c_void,
            ) {
                if success {
                    // Printed, or saved as PDF from the panel.
                    let _ = self.ivars().sender.send(Ok(PrintOutcome::Printed));
                    return;
                }
                // `success == false` is either the user cancelling or a
                // real spool failure. The panel records a cancel as the
                // operation's job disposition (NSPrintCancelJob) — read the
                // operation's *own* printInfo (NSPrintOperation copies the
                // printInfo it is given; the panel mutates the copy). Where
                // the disposition cannot be read, prefer silence over the
                // fallback: a missed failure beats opening the viewer after
                // a deliberate cancel.
                let cancelled = unsafe {
                    operation
                        .cast::<NSPrintOperation>()
                        .as_ref()
                        .map(|op| {
                            let disposition = op.printInfo().jobDisposition();
                            *disposition == *NSPrintCancelJob
                        })
                        .unwrap_or(true)
                };
                let _ = self.ivars().sender.send(if cancelled {
                    Ok(PrintOutcome::Cancelled)
                } else {
                    Err("the print operation failed".to_string())
                });
            }
        }
    );

    impl PrintRunDelegate {
        fn new(sender: mpsc::Sender<Result<PrintOutcome, String>>) -> Retained<Self> {
            let delegate = Self::alloc().set_ivars(PrintRunDelegateIvars { sender });
            let delegate: Retained<Self> = unsafe { objc2::msg_send![super(delegate), init] };
            // AppKit stores the delegate unretained and the completion
            // selector runs on this object, so it must outlive the operation.
            // Leak ours (one small NSObject per user-initiated print) rather
            // than free it from inside its own callback — a use-after-free in
            // the making. Same contract as the retired webview print stack
            // (git `64f5efd^`).
            let _ = Retained::into_raw(delegate.clone());
            delegate
        }
    }

    pub async fn print_pdf(
        app: &tauri::AppHandle,
        parent: &tauri::WebviewWindow,
        path: &str,
    ) -> Result<String, AppError> {
        let outcome = print_pdf_inner(app, parent, path).await;
        // macOS policy (plan §3): no viewer fallback — a failed dialog is
        // an honest warning, and every terminal state removes the preview
        // (nothing else will read it; the warning must not reference it).
        delete_preview(path);
        outcome
    }

    async fn print_pdf_inner(
        app: &tauri::AppHandle,
        parent: &tauri::WebviewWindow,
        path: &str,
    ) -> Result<String, AppError> {
        let webview_window = parent.clone();

        let (tx, rx) = mpsc::channel::<Result<PrintOutcome, String>>();
        let owned_path = path.to_string();

        // AppKit (and the PDFKit print operation) must run on the main
        // thread; the operation is asynchronous and the delegate resolves
        // the channel when it finishes.
        app.run_on_main_thread(move || run_print_operation(&owned_path, &webview_window, tx))
            .map_err(|e| AppError::Unsupported(e.to_string()))?;

        let outcome = tauri::async_runtime::spawn_blocking(move || rx.recv())
            .await
            .map_err(|_| AppError::Unsupported("print operation never completed".into()))?
            .map_err(|_| AppError::Unsupported("print operation never completed".into()))?;

        match outcome {
            Ok(PrintOutcome::Printed) => Ok(OUTCOME_PRINTED.to_string()),
            // The user dismissed the panel: no fallback, no viewer — the
            // caller shows nothing.
            Ok(PrintOutcome::Cancelled) => Ok(OUTCOME_CANCELLED.to_string()),
            // A failed operation is not "dialog unavailable", but on
            // Linux/macOS both are honest failures with no viewer
            // fallback (plan §3) — report the cause either way.
            Err(msg) => Err(AppError::Unsupported(msg)),
        }
    }

    /// Main-thread body: load the PDF and run the print panel modally on
    /// the main window. Never returns the outcome — it travels through the
    /// delegate's channel.
    fn run_print_operation(
        path: &str,
        webview_window: &tauri::WebviewWindow,
        tx: mpsc::Sender<Result<PrintOutcome, String>>,
    ) {
        unsafe {
            let Some(mtm) = MainThreadMarker::new() else {
                let _ = tx.send(Err("print must run on the main thread".to_string()));
                return;
            };

            // Load the document. `printOperationForPrintInfo:…` prints the
            // *document* — printing a PDFView instead (NSView pagination)
            // prints scrollbars and only the visible page.
            let url = NSURL::fileURLWithPath_isDirectory(&NSString::from_str(path), false);
            let Some(document) = PDFDocument::initWithURL(PDFDocument::alloc(), &url) else {
                // No path in the message: the warning must not reference
                // the preview (plan §3 — it is deleted right after).
                let _ = tx.send(Err("cannot open the PDF".to_string()));
                return;
            };

            // Paper follows the document's first page (the export is A4
            // with its margins already inside the MediaBox) and margins are
            // zero, so an A4 sheet maps 1:1. `PageScaleDownToFit` shrinks
            // the page only when the user picks a smaller sheet in the
            // panel — Preview.app behavior.
            let paper = document
                .pageAtIndex(0)
                .map(|page| page.boundsForBox(PDFDisplayBox::MediaBox).size)
                .unwrap_or(NSSize {
                    width: A4_WIDTH_PT,
                    height: A4_HEIGHT_PT,
                });
            let print_info = NSPrintInfo::init(NSPrintInfo::alloc());
            print_info.setPaperSize(paper);
            print_info.setTopMargin(0.0);
            print_info.setBottomMargin(0.0);
            print_info.setLeftMargin(0.0);
            print_info.setRightMargin(0.0);
            print_info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
            print_info.setVerticalPagination(NSPrintingPaginationMode::Fit);

            let Some(operation) = document.printOperationForPrintInfo_scalingMode_autoRotate(
                Some(&print_info),
                PDFPrintScalingMode::PageScaleDownToFit,
                true,
                mtm,
            ) else {
                let _ = tx.send(Err("cannot create the print operation".to_string()));
                return;
            };
            operation.setShowsPrintPanel(true);
            operation.setShowsProgressPanel(true);
            // Keep the app responsive while the panel is up (the same
            // configuration the retired webview print stack used).
            operation.setCanSpawnSeparateThread(true);
            let job_title = std::path::Path::new(path)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Print".to_string());
            operation.setJobTitle(Some(&NSString::from_str(&job_title)));

            // Preview.app-style panel: page range + copies, the page-setup
            // accessory (paper/orientation/scale), and the preview sheet.
            let panel = NSPrintPanel::new(mtm);
            panel.setOptions(
                NSPrintPanelOptions::ShowsCopies
                    | NSPrintPanelOptions::ShowsPageRange
                    | NSPrintPanelOptions::ShowsPageSetupAccessory
                    | NSPrintPanelOptions::ShowsPreview,
            );
            operation.setPrintPanel(&panel);

            let Some(window) = main_window(webview_window) else {
                let _ = tx.send(Err("main window has no NSWindow".to_string()));
                return;
            };
            let delegate = PrintRunDelegate::new(tx);
            // Asynchronous modal run only — the synchronous `runOperation`
            // deadlocks the run loop (WebKit printing wants a running run
            // loop to build its page preview) and yields blank pages.
            operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                window,
                Some(&*delegate),
                Some(sel!(printOperationDidRun:success:contextInfo:)),
                std::ptr::null_mut(),
            );
        }
    }

    /// The main window's `NSWindow`, for the modal print panel (borrowed —
    /// the window outlives the print operation).
    fn main_window(webview_window: &tauri::WebviewWindow) -> Option<&NSWindow> {
        let ptr = webview_window.ns_window().ok()?;
        Some(unsafe { &*(ptr as *const NSWindow) })
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use std::sync::mpsc;
    use std::time::Duration;

    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
    use webview2_com::{ExecuteScriptCompletedHandler, NavigationCompletedEventHandler};
    use windows::core::{BOOL, PCWSTR, PWSTR};

    use super::{delete_preview, fallback_open, OUTCOME_OPENED};
    use crate::error::AppError;

    /// Label of the transient print window. A second webview — the main
    /// webview must never navigate away from the app.
    const PRINT_WINDOW_LABEL: &str = "print";

    /// Windows failure policy (plan §3): the print window is viewer-based,
    /// so the system viewer is an in-kind fallback — open it (verified)
    /// and report `"fallback"`; only when that fails too does the error
    /// surface (naming where the PDF is — the preview is kept for it).
    async fn fail_with_fallback(path: &str, cause: String) -> Result<String, AppError> {
        match fallback_open(path).await {
            Ok(outcome) => Ok(outcome),
            Err(e) => Err(AppError::Unsupported(format!("{cause}; {e}"))),
        }
    }

    /// How long the PDF load may take before we declare the dialog
    /// unavailable (plan §7 step 3).
    const LOAD_TIMEOUT: Duration = Duration::from_secs(15);

    /// The print entry: the PAGE-driven one — `window.print()`, what Edge
    /// runs for Ctrl+P on a PDF — routed through the PDF viewer's own print
    /// routine. Never the host-driven `ICoreWebView2_16::ShowPrintUI`: that
    /// bypasses the viewer's print routine and prints the viewer's *shell*
    /// document instead of the PDF's pages — its preview and output are a
    /// single empty page (spike Q1 of the print plan failed; the same print
    /// pipeline carries WebView2Feedback#5577's blank-PDF-print regression).
    ///
    /// `window.print()` BLOCKS until the dialog closes per the HTML spec —
    /// but NOT in this document: the PDF viewer overrides it with its own
    /// (asynchronous) print routine and the call returns immediately. And
    /// no dialog-close *event* exists either: Chromium never fires
    /// `afterprint` on PDF pages ("It's just a bug in Chrome — PDF pages
    /// behave differently because of the way the PDF viewer is
    /// implemented", chromium-extensions), and a web message would be
    /// fatal: wry's IPC handler builds an `http::Request` from the posting
    /// document's URL and `.unwrap()`s it (wry 0.55.1
    /// `src/webview2/mod.rs`), and a `file://` document — our preview PDF —
    /// parses as `InvalidUri(InvalidFormat)`, aborting the process from
    /// inside the WebView2 callback (wry#1255, fixed upstream in wry >=
    /// 0.56.1 — stays pinned here until the Tauri stack moves). So the
    /// print window is deliberately kept open after the dialog (see
    /// `print_pdf`): it is the preview and reprint surface — its viewer's
    /// print button opens the dialog again — and its close button deletes
    /// the preview, matching how every Windows app leaves its window up
    /// after the print dialog closes.
    const PRINT_SCRIPT: &str = "window.print()";

    pub async fn print_pdf(
        app: &tauri::AppHandle,
        parent: &tauri::WebviewWindow,
        path: &str,
    ) -> Result<String, AppError> {
        let url = match file_url(path) {
            Ok(url) => url,
            Err(cause) => return fail_with_fallback(path, cause).await,
        };
        let expected = url.to_string();

        // One print window at a time.
        if let Some(old) = app.get_webview_window(PRINT_WINDOW_LABEL) {
            let _ = old.destroy();
        }

        let title = format!(
            "Print — {}",
            std::path::Path::new(path)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "PDF".to_string())
        );
        // The window is created on `about:blank`: the load guard must be
        // registered *before* the PDF navigation starts, or it races the
        // load and the timeout false-fires (plan §7 step 2/3).
        // Owned by the calling window so the print window (and the dialog it
        // hosts) stays above the app — the WebView2 print dialog's own
        // top-level belongs to the browser process and its z-order is
        // unreliable (WebView2Feedback#5743).
        let builder = WebviewWindowBuilder::new(
            app,
            PRINT_WINDOW_LABEL,
            WebviewUrl::External("about:blank".parse().expect("about:blank URL")),
        )
        .title(&title)
        .inner_size(900.0, 700.0)
        .focused(true);
        let builder = match builder.owner(parent) {
            Ok(builder) => builder,
            Err(e) => {
                return fail_with_fallback(path, format!("print window unavailable: {e}")).await
            }
        };
        let window = match builder.build() {
            Ok(window) => window,
            Err(e) => {
                return fail_with_fallback(path, format!("print window unavailable: {e}")).await
            }
        };

        // Preview cleanup when the window goes away is armed only after the
        // dialog has opened (below): on every failure path the file must
        // stay behind for the viewer fallback (see `fail_with_fallback`).

        // Load guard, registered before the
        // navigation (Tauri surfaces neither: `on_page_load` fires even for
        // failed loads, and there is no web-message event — plan §7 step 3).
        let (nav_tx, nav_rx) = mpsc::channel::<Result<(), String>>();
        let guard_registered = window
            .with_webview(move |wv| unsafe {
                let Ok(webview) = wv.controller().CoreWebView2() else {
                    let _ = nav_tx.send(Err("no WebView2".to_string()));
                    return;
                };

                // Guard: proceed only when the *PDF* navigation succeeded.
                // The initial `about:blank` load (and any other document)
                // must not satisfy the guard — compare the completed
                // navigation's source against the expected PDF URL.
                let mut token: i64 = 0;
                let _ = webview.add_NavigationCompleted(
                    &NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
                        let (Some(sender), Some(args)) = (sender, args) else {
                            return Ok(());
                        };
                        let mut source = PWSTR::null();
                        sender.Source(&mut source)?;
                        let source = webview2_com::take_pwstr(source);
                        if !source.eq_ignore_ascii_case(&expected) {
                            return Ok(());
                        }
                        let mut ok = BOOL::from(false);
                        args.IsSuccess(&mut ok)?;
                        let _ = nav_tx.send(if ok.as_bool() {
                            Ok(())
                        } else {
                            Err("the PDF failed to load in the print window".to_string())
                        });
                        Ok(())
                    })),
                    &mut token,
                );
            });
        if let Err(e) = guard_registered {
            let _ = window.destroy();
            return fail_with_fallback(path, format!("print window unavailable: {e}")).await;
        }

        if let Err(e) = window.navigate(url) {
            let _ = window.destroy();
            return fail_with_fallback(path, format!("print window unavailable: {e}")).await;
        }

        // Wait for the guard off the async workers (the COM event arrives
        // on the UI thread, which keeps running its own loop).
        let waited = tauri::async_runtime::spawn_blocking(move || nav_rx.recv_timeout(LOAD_TIMEOUT))
            .await;
        let load_result = match waited {
            Ok(Ok(result)) => result,
            // Timeout, or the guard's sender went away (window closed).
            Ok(Err(_)) => Err("the PDF did not load in the print window".to_string()),
            Err(_) => Err("print load guard never completed".to_string()),
        };
        if let Err(msg) = load_result {
            let _ = window.destroy();
            return fail_with_fallback(path, msg).await;
        }

        // The dialog itself through the PAGE-driven print entry (see
        // PRINT_SCRIPT). Focus first: the dialog attaches to the host
        // window and has been observed opening behind an unfocused one
        // (WebView2Feedback#5743).
        let _ = window.set_focus();
        if let Err(cause) = run_print(&window).await {
            // No cleanup handler armed: the failure path must leave the
            // preview for the viewer fallback (see `fail_with_fallback`)
            // and the exit sweep is its backstop.
            let _ = window.destroy();
            return fail_with_fallback(path, cause).await;
        }

        // The dialog is open (the print call returned immediately — the
        // PDF viewer's override is async, see PRINT_SCRIPT) and the window
        // is deliberately left open: no dialog-close signal exists for PDF
        // documents (PRINT_SCRIPT), and the window is the preview and
        // reprint surface — its viewer's print button opens the dialog
        // again, e.g. for a second copy to another destination. Closing it
        // deletes the preview; the exit sweep is the backstop.
        let cleanup_path = path.to_string();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::Destroyed = event {
                delete_preview(&cleanup_path);
            }
        });
        Ok(OUTCOME_OPENED.to_string())
    }

    /// Issue the print call; resolve once it has been issued. The completion
    /// callback only reports the script's own result — the PDF viewer's
    /// `window.print()` override returns immediately (see PRINT_SCRIPT), so
    /// this is "the dialog opened", not "the dialog closed". The outcome
    /// travels through a channel — `with_webview` runs the closure on the UI
    /// thread and returns nothing.
    async fn run_print(window: &tauri::WebviewWindow) -> Result<(), String> {
        let (tx, rx) = mpsc::channel::<Result<(), String>>();
        window
            .with_webview(move |wv| unsafe {
                let Ok(webview) = wv.controller().CoreWebView2() else {
                    let _ = tx.send(Err("no WebView2".to_string()));
                    return;
                };
                let wide: Vec<u16> = format!("{PRINT_SCRIPT}\0").encode_utf16().collect();
                let done = tx.clone();
                let started = webview.ExecuteScript(
                    PCWSTR::from_raw(wide.as_ptr()),
                    &ExecuteScriptCompletedHandler::create(Box::new(move |hr, _json| {
                        let _ = done.send(if hr.is_ok() {
                            Ok(())
                        } else {
                            Err(format!("the print call failed: {hr:?}"))
                        });
                        Ok(())
                    })),
                );
                if started.is_err() {
                    // The completion callback will never run then.
                    let _ = tx.send(Err("the print call could not be started".to_string()));
                }
            })
            .map_err(|e| format!("print dialog unavailable: {e}"))?;

        let outcome = tauri::async_runtime::spawn_blocking(move || rx.recv())
            .await
            .map_err(|_| "the print call never completed".to_string())?;
        match outcome {
            Ok(Ok(())) => Ok(()),
            // The completion handler went away with the webview (dialog
            // aborted) — cancellation is Ok (plan §3).
            Err(_) => Ok(()),
            Ok(Err(msg)) => Err(msg),
        }
    }

    /// `file://` URL for the preview PDF (dunce-canonicalized: WebView2
    /// rejects the `\\?\` verbatim prefix).
    fn file_url(path: &str) -> Result<tauri::Url, String> {
        let plain = dunce::canonicalize(path).unwrap_or_else(|_| std::path::PathBuf::from(path));
        tauri::Url::from_file_path(&plain).map_err(|_| "not a file path".to_string())
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
mod platform {
    use super::fallback_open;
    use crate::error::AppError;

    /// Mobile has no print dialog: the viewer fallback is the only path
    /// (plan §3) — same UX as before.
    pub async fn print_pdf(
        _app: &tauri::AppHandle,
        _parent: &tauri::WebviewWindow,
        path: &str,
    ) -> Result<String, AppError> {
        fallback_open(path).await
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
