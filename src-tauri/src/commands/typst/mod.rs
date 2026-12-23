//! Typst → PDF compilation for the typeset PDF export.
//!
//! The frontend generator (`src/lib/export/typst/`) produces `main.typ` plus
//! virtual asset files and hands them here over IPC together with the final
//! `save_path`; Rust compiles and writes the PDF itself and returns only
//! non-fatal Typst warnings. Contracts (see `.opencode/plans/typst-pdf-export.md`
//! §5.1):
//!
//! - **No raw byte arrays over IPC.** Fonts are loaded on this side once per
//!   process (the embedded allowlist in `EMBEDDED_FONTS` first, system fonts
//!   as fallback — one shared scan in [`crate::fonts`]), and the PDF is
//!   written straight to `save_path`. The asset inputs do cross IPC as
//!   base64 strings (1.33× — the old JSON number-array shape was ~4×
//!   bloat); neither fonts nor PDF bytes ever travel through JS.
//! - **Determinism with real metadata.** Every clock (`datetime.today()`, the
//!   PDF creation timestamp) reads one injectable instant: production stamps
//!   the real generation time so the PDF properties carry a truthful
//!   Created/Modified date, while tests pin the instant and get byte-identical
//!   output (`compiles_are_byte_stable`). Determinism is therefore
//!   "same instant → same bytes", and only the metadata varies in real runs.
//! - **A4 comes from the markup** — the generator emits the
//!   `#set page(paper: "a4", margin: 10mm)` preamble; this module just
//!   guarantees the pipeline reproduces it (asserted via the MediaBox).
//! - `compile_typst_to_bytes` is the pure core (used by tests); the Tauri
//!   command is a thin save-path wrapper around it.
//!
//! Module split: [`world`] owns the [`typst::World`] + font runtime +
//! clock, [`fonts`] the SVG/Typst font-family resolution engine, and
//! [`compile`] the compile core + `compile_typst_pdf` command.

mod compile;
mod fonts;
mod world;

pub use compile::{compile_typst_pdf, compile_typst_to_bytes_at};
