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
//! - **Windows** (§7): WebView2 `ShowPrintUI` (Chromium print preview) in a
//!   small visible print window, with a navigation-success load guard and an
//!   `afterprint` close signal.
//! - **Everything else** (Android/iOS): `AppError::Unsupported` — the
//!   frontend falls back to opening the PDF in the system viewer.
//!
//! Fallback contract (plan §3): whenever the dialog cannot be shown this
//! returns `AppError::Unsupported` (or an IO error for a missing file) and
//! the frontend (`print-preview.ts#printPreview`) falls back to
//! open-in-viewer — printing must never dead-end on an error.
//!
//! Preview-file lifetime (plan §3): the preview PDF the caller compiled is
//! deleted here once the dialog interaction has finished *successfully* —
//! the failure path must leave it for the open-in-viewer fallback, and
//! `sweep_print_preview` on exit is the backstop for everything else.

use crate::error::AppError;

/// Hand the PDF at `path` to the system print dialog.
///
/// Resolves when the dialog interaction completes (printed, saved to file
/// from inside the dialog, or cancelled — cancellation is `Ok`). On Windows
/// the API is fire-and-forget and the command resolves once the dialog has
/// opened (plan §3, "IPC shape").
#[tauri::command]
pub async fn print_pdf(app: tauri::AppHandle, path: String) -> Result<(), AppError> {
    // A missing file is a caller error on every platform — fail before any
    // dialog so the frontend's error toast is truthful (the fallback would
    // only fail the same way).
    std::fs::File::open(&path).map_err(AppError::Io)?;
    platform::print_pdf(&app, &path).await
}

/// Best-effort removal of a finished preview file (see the module docs).
fn delete_preview(path: &str) {
    let _ = std::fs::remove_file(path);
}

#[cfg(target_os = "linux")]
mod platform {
    use std::os::fd::AsFd;

    use ashpd::desktop::print::{PrintOptions, PrintProxy};
    use ashpd::WindowIdentifier;
    use tauri::Manager;

    use super::delete_preview;
    use crate::error::AppError;

    pub async fn print_pdf(app: &tauri::AppHandle, path: &str) -> Result<(), AppError> {
        let proxy = PrintProxy::new().await.map_err(unavailable)?;

        let file = std::fs::File::open(path).map_err(AppError::Io)?;
        // No `PreparePrint` token: the portal shows the dialog *and* spools
        // the already-typeset document with the user's settings — the PDF
        // must never be re-laid-out from returned settings. The `await`
        // spans the whole dialog: ashpd resolves the request future when
        // the portal's Response signal arrives (printed / print-to-file /
        // cancelled).
        let request = proxy
            .print(
                parent_window(app).as_ref(),
                "Print",
                &file.as_fd(),
                PrintOptions::default().set_modal(true),
            )
            .await
            .map_err(unavailable)?;
        request.response().map_err(unavailable)?;

        delete_preview(path);
        Ok(())
    }

    /// Parent-window identifier so the portal dialog attaches to the main
    /// window. Best-effort: a detached dialog is acceptable, failing the
    /// print over it is not.
    ///
    /// X11 only: the xid converts synchronously (`from_xid`). On Wayland
    /// the identifier needs the xdg-foreign export dance
    /// (`WindowIdentifier::from_wayland_raw`), whose future holds raw
    /// pointers and is therefore `!Send` — it cannot run inside a Tauri
    /// command future. The portal dialog is a separate process's window
    /// anyway; without an identifier it just loses the transient stacking
    /// hint.
    fn parent_window(app: &tauri::AppHandle) -> Option<WindowIdentifier> {
        use raw_window_handle::{HasWindowHandle, RawWindowHandle};

        let window = app.get_webview_window("main")?;
        match window.window_handle().ok()?.as_raw() {
            RawWindowHandle::Xlib(h) => Some(WindowIdentifier::from_xid(h.window)),
            RawWindowHandle::Xcb(h) => Some(WindowIdentifier::from_xid(h.window.get().into())),
            _ => None,
        }
    }

    fn unavailable(e: ashpd::Error) -> AppError {
        AppError::Unsupported(format!("print dialog unavailable: {e}"))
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
        NSPrintInfo, NSPrintPanel, NSPrintPanelOptions, NSPrintingPaginationMode, NSWindow,
    };
    use objc2_foundation::{NSObjectProtocol, NSSize, NSString, NSURL};
    use objc2_pdf_kit::{PDFDisplayBox, PDFDocument, PDFPrintScalingMode};
    use tauri::Manager;

    use super::delete_preview;
    use crate::error::AppError;

    /// A4 sheet in points — the fallback paper size when the document's
    /// first page cannot be read (the export geometry contract is A4).
    const A4_WIDTH_PT: f64 = 210.0 / 25.4 * 72.0;
    const A4_HEIGHT_PT: f64 = 297.0 / 25.4 * 72.0;

    /// Completion delegate for the print operation. AppKit sends
    /// `printOperationDidRun:success:contextInfo:` exactly once when the
    /// operation finishes (printed, saved as PDF from the panel, or
    /// cancelled); the result travels to `print_pdf` through the channel.
    pub struct PrintRunDelegateIvars {
        sender: mpsc::Sender<Result<(), String>>,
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
                _operation: *mut AnyObject,
                success: bool,
                _context_info: *mut c_void,
            ) {
                let _ = self.ivars().sender.send(if success {
                    Ok(())
                } else {
                    Err("the print operation failed".to_string())
                });
            }
        }
    );

    impl PrintRunDelegate {
        fn new(sender: mpsc::Sender<Result<(), String>>) -> Retained<Self> {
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

    pub async fn print_pdf(app: &tauri::AppHandle, path: &str) -> Result<(), AppError> {
        let webview_window = app
            .get_webview_window("main")
            .ok_or_else(|| AppError::NotFound("main window".into()))?;

        let (tx, rx) = mpsc::channel::<Result<(), String>>();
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
            Ok(()) => {
                delete_preview(path);
                Ok(())
            }
            // A failed operation is not "dialog unavailable", but the
            // fallback contract treats every print failure the same way
            // (open the PDF in the viewer) — report it as such.
            Err(msg) => Err(AppError::Unsupported(msg)),
        }
    }

    /// Main-thread body: load the PDF and run the print panel modally on
    /// the main window. Never returns the outcome — it travels through the
    /// delegate's channel.
    fn run_print_operation(
        path: &str,
        webview_window: &tauri::WebviewWindow,
        tx: mpsc::Sender<Result<(), String>>,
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
                let _ = tx.send(Err(format!("cannot open PDF: {path}")));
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
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PRINT_DIALOG_KIND_BROWSER, ICoreWebView2_16,
    };
    use webview2_com::{NavigationCompletedEventHandler, WebMessageReceivedEventHandler};
    use windows::core::{BOOL, Interface, PWSTR};

    use super::delete_preview;
    use crate::error::AppError;

    /// Label of the transient print window. A second webview — the main
    /// webview must never navigate away from the app.
    const PRINT_WINDOW_LABEL: &str = "print";

    /// Marker of the `afterprint` close message (WebView2Feedback#3266's
    /// pattern: the page posts, the host closes the print window).
    const PRINT_DONE_MESSAGE: &str = "print-done";

    /// Installed into every document of the print window; when the print
    /// preview closes (printed or cancelled) Chromium fires `afterprint`.
    /// Best-effort by design: it may not fire for the PDF-viewer document
    /// (plan §11) — the window's close button is the backstop.
    const AFTERPRINT_SCRIPT: &str = r#"
window.addEventListener('afterprint', () => {
  try { window.chrome.webview.postMessage('print-done'); } catch (e) {}
});
"#;

    /// How long the PDF load may take before we declare the dialog
    /// unavailable (plan §7 step 3).
    const LOAD_TIMEOUT: Duration = Duration::from_secs(15);

    pub async fn print_pdf(app: &tauri::AppHandle, path: &str) -> Result<(), AppError> {
        let url = file_url(path)?;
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
        let window = WebviewWindowBuilder::new(
            app,
            PRINT_WINDOW_LABEL,
            WebviewUrl::External("about:blank".parse().expect("about:blank URL")),
        )
        .title(&title)
        .inner_size(900.0, 700.0)
        .focused(true)
        .build()
        .map_err(|e| AppError::Unsupported(format!("print window unavailable: {e}")))?;

        // Preview cleanup when the window goes away (printed, cancelled, or
        // closed manually). `ShowPrintUI` is fire-and-forget — this is the
        // only "the dialog interaction is over" signal we get; the exit
        // sweep covers the crash path.
        let cleanup_path = path.to_string();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::Destroyed = event {
                delete_preview(&cleanup_path);
            }
        });

        // Load guard + `afterprint` close signal, registered before the
        // navigation (Tauri surfaces neither: `on_page_load` fires even for
        // failed loads, and there is no web-message event — plan §7 step 3).
        let (nav_tx, nav_rx) = mpsc::channel::<Result<(), String>>();
        let close_app = app.clone();
        window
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

                // Close signal from the page's `afterprint` handler.
                let _ = webview.add_WebMessageReceived(
                    &WebMessageReceivedEventHandler::create(Box::new(move |_sender, args| {
                        let Some(args) = args else {
                            return Ok(());
                        };
                        let mut message = PWSTR::null();
                        if args.TryGetWebMessageAsString(&mut message).is_err() {
                            return Ok(());
                        }
                        let text = webview2_com::take_pwstr(message);
                        if text == PRINT_DONE_MESSAGE {
                            if let Some(win) = close_app.get_webview_window(PRINT_WINDOW_LABEL) {
                                let _ = win.destroy();
                            }
                        }
                        Ok(())
                    })),
                    &mut token,
                );
            })
            .map_err(|e| AppError::Unsupported(format!("print window unavailable: {e}")))?;

        window
            .navigate(url)
            .map_err(|e| AppError::Unsupported(format!("print window unavailable: {e}")))?;

        // Wait for the guard off the async workers (the COM event arrives
        // on the UI thread, which keeps running its own loop).
        let loaded =
            tauri::async_runtime::spawn_blocking(move || nav_rx.recv_timeout(LOAD_TIMEOUT))
                .await
                .map_err(|_| AppError::Unsupported("print load guard never completed".into()))?;
        match loaded {
            Ok(Ok(())) => {}
            Ok(Err(msg)) => {
                let _ = window.destroy();
                return Err(AppError::Unsupported(msg));
            }
            // Timeout, or the guard's sender went away (window closed).
            Err(_) => {
                let _ = window.destroy();
                return Err(AppError::Unsupported(
                    "the PDF did not load in the print window".to_string(),
                ));
            }
        }

        // `afterprint` → close signal, then the dialog itself (BROWSER
        // kind: the Chromium print preview with live pages — spike Q5).
        let _ = window.eval(AFTERPRINT_SCRIPT);
        window
            .with_webview(move |wv| unsafe {
                let Ok(webview) = wv.controller().CoreWebView2() else {
                    return;
                };
                let Ok(v16) = webview.cast::<ICoreWebView2_16>() else {
                    return;
                };
                let _ = v16.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_BROWSER);
            })
            .map_err(|e| AppError::Unsupported(format!("print dialog unavailable: {e}")))?;

        // Resolved at dialog *open* — `ShowPrintUI` reports nothing back
        // (plan §3, "IPC shape"); the window's Destroyed event cleans up.
        Ok(())
    }

    /// `file://` URL for the preview PDF (dunce-canonicalized: WebView2
    /// rejects the `\\?\` verbatim prefix).
    fn file_url(path: &str) -> Result<tauri::Url, AppError> {
        let plain = dunce::canonicalize(path).unwrap_or_else(|_| std::path::PathBuf::from(path));
        tauri::Url::from_file_path(&plain)
            .map_err(|_| AppError::Unsupported(format!("not a file path: {path}")))
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
mod platform {
    use crate::error::AppError;

    pub async fn print_pdf(_app: &tauri::AppHandle, _path: &str) -> Result<(), AppError> {
        Err(AppError::Unsupported(
            "no system print dialog on this platform".to_string(),
        ))
    }
}
