mod commands;
mod error;
mod migrate;
mod protocol;
mod state;

// Pure cores re-exported for the headless export helper
// (`examples/compile-typst.rs` — the compile/rasterize backend for
// `testing/tools/review-runner`). The examples are external crate users,
// so they can only reach these through the crate root; everything else in
// `commands` stays behind the Tauri command wrappers.
pub use commands::svg::rasterize_svg_sync;
pub use commands::typst_export::compile_typst_to_bytes_at;

use std::env;
use tauri::Manager;

use commands::file::{
    canonicalize_paths, create_file, delete_file, get_file_info, get_file_mtime, is_file_writable,
    list_files, opened_urls, read_file, read_file_as_base64, write_file, write_file_binary,
};
use commands::print_dialog::print_pdf;
use commands::svg::rasterize_svg;
use commands::typst_export::{compile_typst_pdf, sweep_print_preview};
use commands::warnings::{
    clear_warnings, list_warnings, record_warning, remove_warning, WarningsLog,
};
use commands::window::{
    flush_window_state, force_close_window, list_windows, quit_app, report_tabs, save_window_state,
    save_window_state_debounced, window_for_path, window_geometry,
};
use state::{MissingFiles, OpenedUrls, WindowRegistry};

#[cfg(target_os = "linux")]
fn configure_platform() {
    std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
}

#[cfg(target_os = "windows")]
fn configure_platform() {
    std::env::set_var(
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "--disable-features=msWebOOUI",
    );
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
fn configure_platform() {}

/// Whether the built-in Tauri updater should be active.
///
/// Sandboxed / package-managed installs (Flatpak, Snap, Windows Store)
/// own the update lifecycle themselves (`flatpak update`, `snap refresh`,
/// Microsoft Store). Running the in-app updater there would either fail
/// (read-only filesystem) or conflict with the system updater, so we
/// disable it.
fn updater_enabled() -> bool {
    if std::path::Path::new("/.flatpak-info").exists() {
        return false;
    }
    if env::var_os("SNAP").is_some() {
        return false;
    }
    // MSIX-packaged apps always run from
    // `C:\Program Files\WindowsApps\<PackageFamilyName>_…\`.
    #[cfg(target_os = "windows")]
    if std::env::current_exe()
        .ok()
        .and_then(|p| p.to_str().map(|s| s.to_owned()))
        .is_some_and(|path| path.contains("\\WindowsApps\\"))
    {
        return false;
    }
    true
}

#[tauri::command]
fn is_updater_enabled() -> bool {
    updater_enabled()
}

/// Extract a filesystem path from a `file:///` URL.
/// For `file:///path/to/file.md` returns `/path/to/file.md`.
#[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
fn url_to_path(url: &tauri::Url) -> String {
    if url.scheme() == "file" {
        url.path().to_string()
    } else {
        url.to_string()
    }
}

/// Partition raw command-line arguments into existing files (canonicalized,
/// deduped, order preserved) and unresolvable names (original spelling,
/// deduped). Deduping here guarantees a file given twice — or once via
/// different spellings of the same path — is only ever opened once.
///
/// `dunce::canonicalize` (not `fs::canonicalize`) so paths never carry the
/// Windows `\\?\` verbatim prefix — it would leak into resolved relative
/// links and is rejected by OS-shell APIs (`openPath` / `ShellExecute`).
fn resolve_cli_files(args: impl Iterator<Item = String>) -> (Vec<String>, Vec<String>) {
    let mut opened: Vec<String> = Vec::new();
    let mut missing: Vec<String> = Vec::new();
    for arg in args {
        match dunce::canonicalize(&arg) {
            Ok(p) => {
                let p = p.to_string_lossy().into_owned();
                if !opened.contains(&p) {
                    opened.push(p);
                }
            }
            Err(_) => {
                if !missing.contains(&arg) {
                    missing.push(arg);
                }
            }
        }
    }
    (opened, missing)
}

/// Where externally opened files (second-instance forwards, macOS Apple
/// Events) should land: a file already open in some window activates its tab
/// there (`activate`), anything else opens as a tab in the focused window
/// (`open`). Destinations group in first-seen order; `primary` is the
/// destination of the first file — the window to raise.
#[derive(Default, Debug, PartialEq)]
struct OpenRoute {
    /// (window label, paths) — deliver as `activate-tab`.
    activate: Vec<(String, Vec<String>)>,
    /// (window label, paths) — deliver as `open-file`.
    open: Vec<(String, Vec<String>)>,
    primary: Option<String>,
}

fn push_grouped(groups: &mut Vec<(String, Vec<String>)>, label: String, path: String) {
    match groups.iter_mut().find(|(l, _)| *l == label) {
        Some((_, paths)) => paths.push(path),
        None => groups.push((label, vec![path])),
    }
}

fn plan_route(
    paths: Vec<String>,
    mut owner_of: impl FnMut(&str) -> Option<String>,
    fallback: String,
) -> OpenRoute {
    let mut route = OpenRoute::default();
    for path in paths {
        let (list, label) = match owner_of(&path) {
            Some(label) => (&mut route.activate, label),
            None => (&mut route.open, fallback.clone()),
        };
        push_grouped(list, label.clone(), path);
        if route.primary.is_none() {
            route.primary = Some(label);
        }
    }
    route
}

/// The window that currently has OS focus, if any.
fn focused_window_label(app: &tauri::AppHandle) -> Option<String> {
    app.webview_windows()
        .into_iter()
        .find(|(_, w)| w.is_focused().unwrap_or(false))
        .map(|(label, _)| label)
}

/// Deliver externally opened files into the running windows (see
/// [`plan_route`]). The paths are also stashed in `OpenedUrls` so a delivery
/// that beats the frontend's mount is picked up by the startup drain — which
/// runs exactly once, so post-mount stashes are inert and the `open-file`
/// emit is what lands.
fn route_external_opens(app: &tauri::AppHandle, args: Vec<String>) {
    use tauri::Emitter;

    let (opened, missing) = resolve_cli_files(args.into_iter());
    app.state::<OpenedUrls>()
        .0
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .extend(opened.clone());

    let winreg = app.state::<WindowRegistry>();
    let fallback = focused_window_label(app).unwrap_or_else(|| "main".to_string());
    let route = plan_route(opened, |path| window_for_path(&winreg, path), fallback);

    for (label, paths) in route.activate.iter() {
        let _ = app.emit_to(
            tauri::EventTarget::Window {
                label: label.clone(),
            },
            "activate-tab",
            paths.clone(),
        );
    }
    for (label, paths) in route.open.iter() {
        let _ = app.emit_to(
            tauri::EventTarget::Window {
                label: label.clone(),
            },
            "open-file",
            paths.clone(),
        );
    }
    if !missing.is_empty() {
        let label = route.primary.clone().unwrap_or_else(|| "main".to_string());
        let _ = app.emit_to(
            tauri::EventTarget::Window { label },
            "missing-files",
            missing,
        );
    }
    if let Some(label) = route.primary {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.set_focus();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    configure_platform();
    let (cli_file, cli_missing) = resolve_cli_files(env::args().skip(1));

    let mut builder = tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("localimg", protocol::localimg_protocol_handler)
        // Must be the first plugin registered (plugins run in order): a
        // second launch (e.g. "Open with" while the app runs) forwards its
        // file arguments here and exits, before any other plugin sees it.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // argv[0] is the second launch's program path.
            route_external_opens(app, argv.into_iter().skip(1).collect());
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init());

    if updater_enabled() {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder = builder.plugin(tauri_plugin_process::init());

    let app = builder
        .manage(OpenedUrls(std::sync::Mutex::new(cli_file)))
        .manage(MissingFiles(std::sync::Mutex::new(cli_missing)))
        .manage(WindowRegistry::default())
        .manage(WarningsLog::default())
        .invoke_handler(tauri::generate_handler![
            read_file,
            read_file_as_base64,
            write_file,
            write_file_binary,
            list_files,
            create_file,
            delete_file,
            get_file_mtime,
            get_file_info,
            is_file_writable,
            opened_urls,
            canonicalize_paths,
            report_tabs,
            list_windows,
            save_window_state,
            force_close_window,
            quit_app,
            window_geometry,
            rasterize_svg,
            compile_typst_pdf,
            print_pdf,
            list_warnings,
            record_warning,
            remove_warning,
            clear_warnings,
            is_updater_enabled
        ])
        // Every document window tracks its own geometry; the transient
        // Windows print window is not a document window and is skipped.
        .on_window_event(|window, event| {
            if window.label() == "print" {
                return;
            }
            match event {
                tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                    save_window_state_debounced(window.app_handle(), window.label());
                }
                tauri::WindowEvent::Destroyed => {
                    // The registry answers "which window shows this file?"
                    // for the OS-open routing — a destroyed window must not.
                    window
                        .app_handle()
                        .state::<WindowRegistry>()
                        .0
                        .lock()
                        .unwrap_or_else(|p| p.into_inner())
                        .remove(window.label());
                }
                _ => {}
            }
        })
        .setup(|app| {
            // Temporary one-time migration of 1.7.x state off the legacy
            // identifier folders (see src/migrate.rs — deleting that module
            // and this call removes the migration entirely). Must run before
            // any store file is opened below.
            migrate::migrate(app);

            // Load the app-wide warnings log (opens its store — after the
            // migration above, like every other store file).
            commands::warnings::init(app.handle());

            // Restore the main window's geometry before the frontend loads
            // (windowState:<label>; the legacy "windowState" key is the
            // fallback — see the migration contract). Child windows are
            // created by the frontend from `window_geometry`.
            if let Some(state) = commands::window::read_window_state(app.handle(), "main") {
                if let Some(window) = app.get_webview_window("main") {
                    if state.maximized {
                        let _ = window.maximize();
                    } else {
                        let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                            width: state.width as u32,
                            height: state.height as u32,
                        }));
                        let win = window.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(100));
                            let _ = win.set_position(tauri::Position::Physical(
                                tauri::PhysicalPosition {
                                    x: state.x as i32,
                                    y: state.y as i32,
                                },
                            ));
                        });
                    }
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    // Single match on the by-value RunEvent: with separate `if let`s the Opened
    // arm partially moves `_event` (it owns `urls: Vec<Url>`) and the later Exit
    // check fails with E0382. That arm is cfg'd out on Linux/Windows, so the bug
    // only surfaces when compiling for macOS/iOS/Android — keep both checks in
    // one match so every target shares the dispatch.
    app.run(|_app, _event| match _event {
        #[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
        tauri::RunEvent::Opened { urls } => {
            // Same routing as the single-instance forwards: files already
            // open activate their tab in that window, the rest open in the
            // focused one (canonicalized inside, so a file already open
            // under a different spelling is recognized).
            route_external_opens(_app, urls.iter().map(url_to_path).collect());
        }
        tauri::RunEvent::Exit => {
            // Settle any debounced window-state write on the way out; the
            // trailing timer would otherwise lose the final geometry.
            flush_window_state(_app);
            // The Print flow's PDF preview (see src/lib/export/print-preview.ts)
            // must not outlive the session: sweep it before the process ends.
            sweep_print_preview(_app);
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn resolve_cli_files_partitions_and_dedupes() {
        let dir = tempdir().unwrap();
        let a = dir.path().join("a.md");
        let b = dir.path().join("b.md");
        std::fs::write(&a, "a").unwrap();
        std::fs::write(&b, "b").unwrap();
        let canonical_a = dunce::canonicalize(&a)
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let canonical_b = dunce::canonicalize(&b)
            .unwrap()
            .to_string_lossy()
            .into_owned();

        let (opened, missing) = resolve_cli_files(
            vec![
                a.to_string_lossy().into_owned(),
                b.to_string_lossy().into_owned(),
                // The same file again, spelled differently.
                dir.path()
                    .join(".")
                    .join("a.md")
                    .to_string_lossy()
                    .into_owned(),
                "/nonexistent/nope.md".to_string(),
                // The same missing name again.
                "/nonexistent/nope.md".to_string(),
            ]
            .into_iter(),
        );

        assert_eq!(opened, vec![canonical_a, canonical_b]);
        assert_eq!(missing, vec!["/nonexistent/nope.md".to_string()]);
    }

    #[test]
    fn resolve_cli_files_keeps_original_spelling_and_order() {
        let dir = tempdir().unwrap();
        let b = dir.path().join("b.md");
        std::fs::write(&b, "b").unwrap();

        let (opened, missing) = resolve_cli_files(
            vec![
                "relative-nope.md".to_string(),
                b.to_string_lossy().into_owned(),
            ]
            .into_iter(),
        );

        assert_eq!(
            opened,
            vec![dunce::canonicalize(&b)
                .unwrap()
                .to_string_lossy()
                .into_owned()]
        );
        assert_eq!(missing, vec!["relative-nope.md".to_string()]);
    }

    #[test]
    fn resolve_cli_files_handles_empty_input() {
        let (opened, missing) = resolve_cli_files(std::iter::empty());
        assert!(opened.is_empty());
        assert!(missing.is_empty());
    }

    #[test]
    fn plan_route_activates_files_already_open_elsewhere() {
        // /b.md is open in "doc-1"; /a.md is not open anywhere and falls back
        // to the focused window "main".
        let owners = [("/b.md".to_string(), "doc-1".to_string())];
        let route = plan_route(
            vec!["/a.md".into(), "/b.md".into(), "/c.md".into()],
            |path| {
                owners
                    .iter()
                    .find(|(p, _)| p == path)
                    .map(|(_, label)| label.clone())
            },
            "main".to_string(),
        );

        assert_eq!(
            route.activate,
            vec![("doc-1".to_string(), vec!["/b.md".to_string()])]
        );
        assert_eq!(
            route.open,
            vec![("main".to_string(), vec!["/a.md".into(), "/c.md".into()])]
        );
        // The first file decides which window is raised.
        assert_eq!(route.primary, Some("main".to_string()));
    }

    #[test]
    fn plan_route_groups_by_destination_in_first_seen_order() {
        let route = plan_route(
            vec!["/a.md".into(), "/b.md".into(), "/c.md".into()],
            |path| match path {
                "/a.md" | "/c.md" => Some("doc-2".to_string()),
                _ => Some("doc-1".to_string()),
            },
            "main".to_string(),
        );

        assert_eq!(
            route.activate,
            vec![
                ("doc-2".to_string(), vec!["/a.md".into(), "/c.md".into()]),
                ("doc-1".to_string(), vec!["/b.md".into()]),
            ]
        );
        assert!(route.open.is_empty());
        assert_eq!(route.primary, Some("doc-2".to_string()));
    }

    #[test]
    fn plan_route_without_files_has_no_primary() {
        let route = plan_route(vec![], |_| None, "main".to_string());
        assert_eq!(route, OpenRoute::default());
    }
}
