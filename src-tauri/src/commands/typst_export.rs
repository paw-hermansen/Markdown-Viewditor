//! Typst → PDF compilation for the typeset PDF export.
//!
//! The frontend generator (`src/lib/export/typst/`) produces `main.typ` plus
//! virtual asset files and hands them here over IPC together with the final
//! `save_path`; Rust compiles and writes the PDF itself and returns only
//! non-fatal Typst warnings. Contracts (see `.opencode/plans/typst-pdf-export.md`
//! §5.1):
//!
//! - **No bytes over IPC.** Fonts are loaded on this side once per process
//!   (embedded `typst-assets` fonts first, system fonts as fallback — mirroring
//!   the `FONT_RUNTIME` pattern in `svg.rs`), and the PDF is written straight
//!   to `save_path`. Tauri command IPC serializes `Vec<u8>` as JSON number
//!   arrays (~4× bloat), so neither fonts nor PDF bytes travel through JS.
//! - **Determinism.** The compile timestamp, `datetime.today()`, and the PDF
//!   creation timestamp are pinned to a fixed epoch constant, so repeated
//!   exports of the same document are byte-identical (asserted by the tests —
//!   this is what makes snapshot testing possible across machines).
//! - **A4 comes from the markup** — the generator emits the
//!   `#set page(paper: "a4", margin: 10mm)` preamble; this module just
//!   guarantees the pipeline reproduces it (asserted via the MediaBox).
//! - `compile_typst_to_bytes` is the pure core (used by tests); the Tauri
//!   command is a thin save-path wrapper around it.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::OnceLock;

use typst::diag::{FileError, SourceDiagnostic};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, LibraryExt, World};
use typst_pdf::{PdfOptions, Timestamp};

use crate::error::AppError;

/// The entry file's virtual name. Asset files are addressed relative to it
/// (e.g. `image("dot.png")` resolves to `/{name}` in the same virtual root).
/// All times (`datetime.today()`, the PDF creation timestamp) are pinned to
/// 1970-01-01 so repeated compiles of the same document are byte-identical.
const MAIN_PATH: &str = "/main.typ";

/// Process-wide font runtime (book + fonts), built once: embedded
/// `typst-assets` fonts first so generated markup that names them always
/// resolves identically on every machine, then system fonts as fallback for
/// glyphs the embedded set lacks (CJK etc.). Generated markup must never
/// *depend* on system fonts — they only rescue missing glyphs.
struct FontRuntime {
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
}

fn font_runtime() -> &'static FontRuntime {
    static FONT_RUNTIME: OnceLock<FontRuntime> = OnceLock::new();
    FONT_RUNTIME.get_or_init(|| {
        let mut fonts = Vec::new();

        // Embedded fonts (Libertinus Serif, New Computer Modern + Math,
        // DejaVu Sans Mono — see THIRD-PARTY-LICENSES.md).
        for data in typst_assets::fonts() {
            fonts.extend(Font::iter(Bytes::new(data)));
        }

        // System fonts as fallback only. `load_system_fonts` mirrors resvg's
        // own CLI (see svg.rs `font_runtime`).
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        for face in db.faces() {
            db.with_face_data(face.id, |data, index| {
                if let Some(font) = Font::new(Bytes::new(data.to_vec()), index) {
                    fonts.push(font);
                }
            });
        }

        let book = LazyHash::new(FontBook::from_fonts(fonts.iter()));
        FontRuntime { book, fonts }
    })
}

/// An in-memory `typst::World` over one main source plus optional virtual
/// asset files (images etc.), sharing the process-wide font runtime.
struct TypstWorld {
    library: LazyHash<Library>,
    main: FileId,
    sources: HashMap<FileId, Source>,
    files: HashMap<FileId, Bytes>,
}

impl TypstWorld {
    fn new(main: &str, files: &[(String, Vec<u8>)]) -> Result<Self, AppError> {
        let mut sources = HashMap::new();
        let mut file_map = HashMap::new();

        let main_id = virtual_file_id(MAIN_PATH)?;
        sources.insert(main_id, Source::new(main_id, main.to_string()));

        for (name, bytes) in files {
            validate_virtual_name(name)?;
            let id = virtual_file_id(&format!("/{name}"))?;
            file_map.insert(id, Bytes::new(bytes.clone()));
        }

        Ok(Self {
            library: LazyHash::new(Library::default()),
            main: main_id,
            sources,
            files: file_map,
        })
    }
}

impl World for TypstWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        &font_runtime().book
    }

    fn main(&self) -> FileId {
        self.main
    }

    fn source(&self, id: FileId) -> Result<Source, FileError> {
        self.sources
            .get(&id)
            .cloned()
            .ok_or_else(|| FileError::NotFound(virtual_path_buf(&id)))
    }

    fn file(&self, id: FileId) -> Result<Bytes, FileError> {
        if let Some(bytes) = self.files.get(&id) {
            return Ok(bytes.clone());
        }
        // For locations where `source` succeeds, `file` must too.
        self.source(id)
            .map(|source| Bytes::from_string(source.text().to_string()))
    }

    fn font(&self, index: usize) -> Option<Font> {
        // Out-of-bounds indices are expected (validation against outdated
        // books) — see the World::font contract.
        font_runtime().fonts.get(index).cloned()
    }

    fn today(&self, _offset: Option<Duration>) -> Option<Datetime> {
        // Pinned to the epoch for determinism (see MAIN_PATH docs).
        Datetime::from_ymd(1970, 1, 1)
    }
}

/// Intern a project-rooted virtual path (e.g. `/main.typ`, `/img.png`) as a
/// `FileId`. `VirtualPath::new` validates and normalizes the path.
fn virtual_file_id(vpath: &str) -> Result<FileId, AppError> {
    let path = VirtualPath::new(vpath)
        .map_err(|err| AppError::Encoding(format!("bad virtual path {vpath:?}: {err}")))?;
    Ok(RootedPath::new(VirtualRoot::Project, path).intern())
}

fn virtual_path_buf(id: &FileId) -> PathBuf {
    PathBuf::from(id.vpath().get_without_slash())
}

/// Join Typst diagnostics into one message line.
fn format_diagnostics(diags: &[SourceDiagnostic]) -> String {
    diags
        .iter()
        .map(|diag| diag.message.as_str())
        .collect::<Vec<_>>()
        .join("; ")
}

/// Virtual asset names are flat file names in the compile's virtual root —
/// they must not escape it or smuggle path syntax.
fn validate_virtual_name(name: &str) -> Result<(), AppError> {
    let safe = !name.is_empty()
        && !name.starts_with('/')
        && !name.contains("..")
        && !name.contains('\\')
        && !name.contains('\0');
    if safe {
        Ok(())
    } else {
        Err(AppError::Encoding(format!(
            "unsafe virtual file name: {name:?}"
        )))
    }
}

/// Compile `main` (with optional virtual asset `files`) to PDF bytes plus any
/// non-fatal Typst warnings. Pure — no filesystem or IPC. Deterministic for
/// identical inputs (fixed timestamps; fonts resolved once per process).
pub fn compile_typst_to_bytes(
    main: &str,
    files: &[(String, Vec<u8>)],
) -> Result<(Vec<u8>, Vec<String>), AppError> {
    let world = TypstWorld::new(main, files)?;

    let warned = typst::compile(&world);
    let warnings: Vec<String> = warned
        .warnings
        .iter()
        .map(|diag| diag.message.to_string())
        .collect();
    let document = warned
        .output
        .map_err(|diags| AppError::Encoding(format!("typst compile error: {}", format_diagnostics(&diags))))?;

    // `Smart::Auto` ident/creator derive from the document, and the timestamp
    // is pinned — repeated exports are byte-identical.
    let fixed_date = Datetime::from_ymd(1970, 1, 1)
        .ok_or_else(|| AppError::Encoding("invalid fixed date".into()))?;
    let options = PdfOptions {
        timestamp: Some(Timestamp::new_utc(fixed_date)),
        ..PdfOptions::default()
    };

    let pdf = typst_pdf::pdf(&document, &options).map_err(|diags| {
        AppError::Encoding(format!("typst PDF export error: {}", format_diagnostics(&diags)))
    })?;
    Ok((pdf, warnings))
}

/// Compile the frontend's Typst source and write the PDF to `save_path`.
/// Resolves when the file is written; PDF bytes never cross IPC (only the
/// `main`/`files` inputs and the returned warnings do).
#[tauri::command]
pub async fn compile_typst_pdf(
    main: String,
    files: Vec<(String, Vec<u8>)>,
    save_path: String,
) -> Result<Vec<String>, AppError> {
    let (pdf, warnings) = compile_typst_to_bytes(&main, &files)?;
    std::fs::write(&save_path, &pdf).map_err(AppError::Io)?;
    Ok(warnings)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real 1×1 PNG for asset embedding.
    const TINY_PNG: &[u8] = &[
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48,
        0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00,
        0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x78,
        0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0xc9, 0xfe, 0x92,
        0xef, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ];

    /// Mirrors the preamble the frontend generator emits (§5.3): A4 sheet,
    /// 10 mm margins.
    const A4_PREAMBLE: &str = "#set page(paper: \"a4\", margin: 10mm)\n";

    /// All `MediaBox` rectangles in the PDF, resolved and numeric.
    fn media_boxes(doc: &lopdf::Document) -> Vec<Vec<f64>> {
        let mut boxes = Vec::new();
        for object in doc.objects.values() {
            let Ok(dict) = object.as_dict() else { continue };
            let Ok(entry) = dict.get(b"MediaBox") else {
                continue;
            };
            let resolved = match entry {
                lopdf::Object::Reference(reference) => doc.get_object(*reference).ok(),
                other => Some(other),
            };
            let Some(lopdf::Object::Array(array)) = resolved else {
                continue;
            };
            let numbers: Vec<f64> = array
                .iter()
                .filter_map(|object| match object {
                    lopdf::Object::Integer(value) => Some(*value as f64),
                    lopdf::Object::Real(value) => Some(*value as f64),
                    _ => None,
                })
                .collect();
            if numbers.len() == 4 {
                boxes.push(numbers);
            }
        }
        boxes
    }

    #[test]
    fn compiles_fixture_to_a4_pdf() {
        let main = format!("{A4_PREAMBLE}= Title\n\nHello, world.\n");
        let (pdf, warnings) = compile_typst_to_bytes(&main, &[]).unwrap();
        assert!(pdf.starts_with(b"%PDF"));
        assert!(warnings.is_empty(), "clean fixture: {warnings:?}");

        let doc = lopdf::Document::load_mem(&pdf).unwrap();
        let boxes = media_boxes(&doc);
        assert!(!boxes.is_empty(), "no MediaBox found");
        for [x0, y0, width, height] in boxes.iter().map(|b| [b[0], b[1], b[2], b[3]]) {
            assert_eq!((x0, y0), (0.0, 0.0));
            // A4: 210 × 297 mm in points (± 0.5 pt for rounding).
            assert!((width - 595.2756).abs() < 0.5, "width {width}");
            assert!((height - 841.8898).abs() < 0.5, "height {height}");
        }
    }

    #[test]
    fn compiles_are_byte_stable() {
        let main = format!("{A4_PREAMBLE}Determinism check.");
        let (first, _) = compile_typst_to_bytes(&main, &[]).unwrap();
        let (second, _) = compile_typst_to_bytes(&main, &[]).unwrap();
        assert_eq!(first, second);
    }

    #[test]
    fn resolves_virtual_asset_files() {
        let main = format!("{A4_PREAMBLE}#repr(read(\"blob.bin\", encoding: none))");
        let (pdf, _) = compile_typst_to_bytes(
            &main,
            &[("blob.bin".to_string(), b"\x00\x01\x02".to_vec())],
        )
        .unwrap();
        assert!(pdf.starts_with(b"%PDF"));
    }

    #[test]
    fn rejects_unsafe_virtual_names() {
        for name in ["", "/abs", "../escape", "a\\b", "nul\0"] {
            let err = compile_typst_to_bytes("x", &[(name.to_string(), vec![])]).unwrap_err();
            assert!(err.to_string().contains("unsafe virtual file name"));
        }
    }

    #[test]
    fn embedded_fonts_are_registered() {
        assert!(
            !font_runtime().fonts.is_empty(),
            "typst-assets embedded fonts must always be present"
        );
    }



    /// End-to-end syntax net for the *generator's* output: a representative
    /// document built the way `src/lib/export/typst/` builds it (every
    /// preamble rule and emission shape). The generator's own tests pin the
    /// strings; this pins that those strings are valid Typst — the class of
    /// bug `#show line: set stroke(…)` (a non-element in a set rule) taught.
    #[test]
    fn generated_typst_output_compiles() {
        let main = r##"#set document(title: "Doc", author: "Ann")
#set page(paper: "a4", margin: 10mm, fill: rgb("#0d1117"))
#set text(size: 12.00pt, fill: rgb("#c9d1d9"))
#show link: set text(fill: rgb("#58a6ff"))
#show heading.where(level: 1): set text(size: 22.50pt, fill: rgb("#f0f6fc"))
#show heading.where(level: 2): set text(size: 18.00pt, fill: rgb("#f0f6fc"))
#show heading.where(level: 3): set text(size: 15.00pt, fill: rgb("#f0f6fc"))
#show heading.where(level: 4): set text(size: 12.75pt, fill: rgb("#f0f6fc"))
#show heading.where(level: 5): set text(size: 11.25pt, fill: rgb("#f0f6fc"))
#show heading.where(level: 6): set text(size: 9.75pt, fill: rgb("#f0f6fc"))
#show raw.where(block: false): set text(fill: rgb("#ff7b72"))
#show raw.where(block: false): it => box(fill: rgb(110, 118, 129, 40%), inset: (x: 2pt, y: 0pt), radius: 2pt, it)
#show raw.where(block: true): set text(fill: rgb("#c9d1d9"))
#show raw.where(block: true): it => block(width: 100%, fill: rgb("#161b22"), inset: 8pt, radius: 4pt, it)
#show quote.where(block: true): set text(fill: rgb("#8b949e"))
#set line(stroke: rgb("#30363d"))

#block(fill: rgb("#161b22"), stroke: 1pt + rgb("#30363d"), radius: 6pt, inset: (x: 12pt, y: 8pt), width: 100%)[
  #box(fill: rgb("#1f6feb"), radius: 3pt, inset: (x: 4pt, y: 1pt))[#text(size: 0.7em, weight: "bold", fill: rgb("#ffffff"))[#"SKILL"]]
  #text(size: 1.25em, weight: "semibold")[#"My Skill"]
  #"Does things"
  #table(
    columns: 2,
    [#strong[#"version"]], [#"2"],
  )
]

= #"Title" <title>

#"Hello " #emph[#"world"] #" " #strong[#"!"] #" and " #link("https://example.com")[#"x"] #" and " #link(<title>)[#"y"] #" and " #raw("code") #" and " #box(stroke: 0.5pt, radius: 2pt, inset: (x: 3pt, y: 1pt), baseline: 2pt)[#"Ctrl"] #" and " #super[#"2"]#sub[#"3"]

#quote(block: true)[
  #"quoted"
]

#list(
  tight: true,
  [#"a"],
  [
    #"parent"
    #list(
      tight: true,
      [#"child"],
    )
  ],
  [#"☐ "#"task"],
)

#enum(
  start: 5,
  tight: true,
  [#"five"],
)

#table(
  columns: 2,
  align: (center, end),
  table.header(
    [#"A"],
    [#"B"],
  ),
  [#"1"],
  [],
)

#box(baseline: 2.25pt, image("math0.png", width: 24.00pt, height: 12.00pt, alt: "x^2"))

#align(center, image("math0.png", width: 24.00pt, alt: "E"))

#align(center, block(breakable: false, image("image0.svg", width: 430.87pt, height: 215.43pt, alt: "mermaid diagram")))

#block(inset: 8pt, radius: 4pt, width: 100%)[
  #text(font: "DejaVu Sans Mono", size: 0.9em, fill: rgb("#000000"))[
    #"fn"#text(fill: rgb("#ff7b72"))[#" main"]#"()"
    #linebreak()
    #"  x = 1"
  ]
]

#"text"#footnote[#"note"] <fn-1>#" again"#footnote(<fn-1>)

#line(length: 100%)"##;

        let svg = "<svg width=\"10\" height=\"10\" viewBox=\"0 0 10 10\"><rect width=\"10\" height=\"10\"/></svg>";
        let files = vec![
            ("image0.svg".to_string(), svg.as_bytes().to_vec()),
            ("math0.png".to_string(), TINY_PNG.to_vec()),
        ];
        let (pdf, _warnings) = compile_typst_to_bytes(main, &files).unwrap();
        assert!(pdf.starts_with(b"%PDF"));
    }

    /// The generator emits code tokens as string literals — that is only
    /// safe because Typst string content preserves whitespace exactly
    /// (markup mode would collapse it). Pinned here so a Typst upgrade that
    /// changed this would be caught.
    #[test]
    fn string_literals_preserve_internal_whitespace() {
        let (two_spaces, _) = compile_typst_to_bytes("[#\"a  b\"]", &[]).unwrap();
        let (one_space, _) = compile_typst_to_bytes("[#\"a b\"]", &[]).unwrap();
        assert_ne!(two_spaces, one_space, "spaces must survive string literals");
        let (tab, _) = compile_typst_to_bytes("[#\"a\\tb\"]", &[]).unwrap();
        assert_ne!(tab, one_space, "tabs must survive string literals");
    }

    #[tokio::test]
    async fn command_writes_pdf_to_save_path() {
        let dir = tempfile::tempdir().unwrap();
        let save_path = dir.path().join("out.pdf");
        let warnings = compile_typst_pdf(
            format!("{A4_PREAMBLE}= Saved\n\nWritten by the command."),
            Vec::new(),
            save_path.to_string_lossy().into_owned(),
        )
        .await
        .unwrap();
        assert!(warnings.is_empty(), "clean fixture: {warnings:?}");
        let bytes = std::fs::read(&save_path).unwrap();
        assert!(bytes.starts_with(b"%PDF"));
    }
}
