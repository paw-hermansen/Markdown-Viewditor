//! Headless export helper for `testing/tools/review-runner`.
//!
//! One JSON request in, one JSON response out — no Tauri runtime, no IPC.
//! The review runner drives it from the Playwright harness (the
//! `/__compile` and `/__rasterize` dev-server routes in
//! `scripts/docs-export/vite.config.ts`) so export-matrix artifacts are
//! produced by the same code the app runs: `compile_typst_to_bytes_at`
//! (the `compile_typst_pdf` command's core) and `rasterize_svg_sync` (the
//! `rasterize_svg` command's core).
//!
//! Usage:
//!   cargo build --example compile-typst
//!   compile-typst <request.json>
//!
//! Requests (JSON, one per invocation):
//!
//! ```json
//! { "action": "compile", "main": "…typst…", "files": [["a.png", "base64…"]],
//!   "savePath": "/abs/out.pdf", "pinClock": 1765000000 }
//! { "action": "rasterize", "svg": "<svg…>", "width": 100, "height": 50,
//!   "scale": 2 }
//! ```
//!
//! - `files` mirrors the `compile_typst_pdf` IPC payload exactly (name +
//!   base64 string): the harness forwards what the frontend sends.
//! - `pinClock` pins `datetime.today()` and the PDF timestamps so repeated
//!   compiles are byte-identical — the review runner's zoom-leak gate
//!   byte-compares two PDFs. `null` = real generation time (production).
//!
//! Response on stdout:
//!
//! ```json
//! { "warnings": ["…"] }        // compile (the PDF is written savePath-side)
//! { "pngBase64": "…" }         // rasterize
//! ```
//!
//! Errors go to stderr and exit 1.

use std::path::PathBuf;

use base64::Engine as _;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum Request {
    Compile {
        main: String,
        files: Vec<(String, String)>,
        #[serde(rename = "savePath")]
        save_path: String,
        #[serde(rename = "pinClock")]
        pin_clock: Option<i64>,
    },
    Rasterize {
        svg: String,
        width: u32,
        height: u32,
        scale: u32,
    },
}

fn main() {
    let Some(path) = std::env::args().nth(1) else {
        eprintln!("usage: compile-typst <request.json>");
        std::process::exit(2);
    };
    let raw = match std::fs::read_to_string(&path) {
        Ok(raw) => raw,
        Err(e) => {
            eprintln!("cannot read request {path}: {e}");
            std::process::exit(1);
        }
    };
    let request: Request = match serde_json::from_str(&raw) {
        Ok(request) => request,
        Err(e) => {
            eprintln!("invalid request {path}: {e}");
            std::process::exit(1);
        }
    };

    let response = match run(request) {
        Ok(json) => json,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    };
    println!("{response}");
}

fn run(request: Request) -> Result<String, String> {
    match request {
        Request::Compile {
            main,
            files,
            save_path,
            pin_clock,
        } => {
            let files: Vec<(String, Vec<u8>)> = files
                .into_iter()
                .map(|(name, base64)| {
                    base64::engine::general_purpose::STANDARD
                        .decode(base64.as_bytes())
                        .map_err(|e| format!("invalid base64 for asset {name:?}: {e}"))
                        .map(|bytes| (name, bytes))
                })
                .collect::<Result<_, String>>()?;
            let (pdf, warnings) = app_lib::compile_typst_to_bytes_at(&main, &files, pin_clock)
                .map_err(|e| e.to_string())?;
            let path = PathBuf::from(&save_path);
            if let Some(parent) = path.parent() {
                if !parent.as_os_str().is_empty() {
                    std::fs::create_dir_all(parent)
                        .map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
                }
            }
            std::fs::write(&path, &pdf)
                .map_err(|e| format!("cannot write {}: {e}", path.display()))?;
            serde_json::to_string(&serde_json::json!({ "warnings": warnings }))
                .map_err(|e| e.to_string())
        }
        Request::Rasterize {
            svg,
            width,
            height,
            scale,
        } => {
            let png = app_lib::rasterize_svg_sync(&svg, width, height, scale)
                .map_err(|e| e.to_string())?;
            let png_b64 = base64::engine::general_purpose::STANDARD.encode(&png);
            serde_json::to_string(&serde_json::json!({ "pngBase64": png_b64 }))
                .map_err(|e| e.to_string())
        }
    }
}
