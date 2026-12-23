//! The in-memory [`typst::World`] behind every typeset-PDF compile: the
//! compile font book (embedded allowlist + system fonts), the virtual
//! file map (main source + asset files), and the one injectable clock.
//! Pure — no filesystem or IPC; see [`super`] for the module contract.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::OnceLock;

use typst::diag::{FileError, SourceDiagnostic};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, LibraryExt, World};

use crate::error::AppError;

/// The entry file's virtual name. Asset files are addressed relative to it
/// (e.g. `image("dot.png")` resolves to `/{name}` in the same virtual root).
const MAIN_PATH: &str = "/main.typ";

/// The embedded-face allowlist (bundle-size contract, plan
/// `.opencode/plans/bundle-size-reduction.md` W1/W3). **Empty — the plan's
/// system-only "B" setting**: no font bytes are embedded at all and the
/// compile font book is the machine's system fonts (fontdb fallback below).
/// Code and ballot glyphs resolve per machine (DejaVu Sans Mono where it
/// exists, otherwise the viewer's own stacks / platform symbol fonts);
/// cross-machine output may differ in wrapping and faces — accepted, the
/// 2026-11-30 Fonts decision (`.opencode/plans/typst-pdf-export.md` §2).
/// The "A" setting (revert to commit `cb4327c`'s allowlist: DejaVu Sans
/// Mono Regular/Bold + Libertinus Serif Regular, vendored in
/// `assets/fonts/`) restores deterministic code/checkmark faces if the S9
/// platform matrix ever demands it.
const EMBEDDED_FONTS: &[&[u8]] = &[];

/// Process-wide font book + fonts, built once: the embedded allowlist
/// (empty today — see `EMBEDDED_FONTS`) is registered first, then the
/// machine's system fonts — one scan per process, shared with the
/// usvg/resvg rasterizer through [`crate::fonts::system_db`]. All text —
/// body, code, ballot glyphs — resolves per machine against this book
/// (2026-11-30 Fonts decision, `.opencode/plans/typst-pdf-export.md` §2 —
/// cross-machine wrapping and faces may differ, accepted); generated
/// markup names only allowlisted or book-resolved families, never bare
/// CSS generics.
pub(super) struct FontRuntime {
    pub(super) book: LazyHash<FontBook>,
    pub(super) fonts: Vec<Font>,
}

pub(super) fn font_runtime() -> &'static FontRuntime {
    static FONT_RUNTIME: OnceLock<FontRuntime> = OnceLock::new();
    FONT_RUNTIME.get_or_init(|| {
        let mut fonts = Vec::new();

        // Embedded allowlist first (empty today — see EMBEDDED_FONTS),
        // system fonts after: the whole book is the machine's fonts.
        for &data in EMBEDDED_FONTS {
            fonts.extend(Font::iter(Bytes::new(data)));
        }

        // System fonts as fallback only, from the shared one-time scan.
        let db = crate::fonts::system_db();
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
pub(super) struct TypstWorld {
    library: LazyHash<Library>,
    main: FileId,
    sources: HashMap<FileId, Source>,
    files: HashMap<FileId, Bytes>,
    /// The document's single clock: Unix seconds for "now" (real in
    /// production, pinned by tests for byte-stable output).
    clock: i64,
}

/// Seconds since the Unix epoch for "now" (0 on clock failure — never
/// panics; a wrong metadata date beats a failed export).
pub(super) fn current_unix_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::SystemTime::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Unix seconds → naive civil date/time (inverse of Hinnant's
/// days-from-civil). No time-crate dependency: this is the only calendar
/// math the export needs.
pub(super) fn civil_datetime(unix_secs: i64) -> (i32, u8, u8, u8, u8, u8) {
    let days = unix_secs.div_euclid(86_400);
    let secs_of_day = unix_secs.rem_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
    (
        year as i32,
        month as u8,
        day as u8,
        (secs_of_day / 3600) as u8,
        ((secs_of_day % 3600) / 60) as u8,
        (secs_of_day % 60) as u8,
    )
}

impl TypstWorld {
    pub(super) fn new(
        main: &str,
        files: &[(String, Vec<u8>)],
        clock: i64,
    ) -> Result<Self, AppError> {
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
            clock,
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

    fn today(&self, offset: Option<Duration>) -> Option<Datetime> {
        // One injectable instant serves `datetime.today()`, the PDF
        // timestamp, and test determinism alike.
        let offset_secs = offset
            .map(|d| {
                let [weeks, days, hours, minutes, seconds] = d.decompose();
                weeks * 604_800 + days * 86_400 + hours * 3_600 + minutes * 60 + seconds
            })
            .unwrap_or(0);
        let (year, month, day, ..) = civil_datetime(self.clock + offset_secs);
        Datetime::from_ymd(year, month, day)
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
pub(super) fn format_diagnostics(diags: &[SourceDiagnostic]) -> String {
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

#[cfg(test)]
mod tests {
    use super::super::compile::compile_typst_to_bytes;
    use super::super::fonts::find_family;
    use super::*;

    /// Mirrors the preamble the frontend generator emits (§5.3) — same
    /// constant as the compile tests use.
    const A4_PREAMBLE: &str = "#set page(paper: \"a4\", margin: 10mm)\n";

    #[test]
    fn resolves_virtual_asset_files() {
        let main = format!("{A4_PREAMBLE}#repr(read(\"blob.bin\", encoding: none))");
        let (pdf, _) =
            compile_typst_to_bytes(&main, &[("blob.bin".to_string(), b"\x00\x01\x02".to_vec())])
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

    /// The allowlist contract (`EMBEDDED_FONTS`): under the system-only "B"
    /// setting there are no embedded faces and this asserts nothing — the
    /// book coverage lives in `checkmark_fonts_cover_both_glyphs` and the
    /// compile nets. With a non-empty allowlist (the "A" setting, commit
    /// `cb4327c`) every listed family must be in the book.
    #[test]
    fn embedded_fonts_are_registered() {
        let book = &font_runtime().book;
        if EMBEDDED_FONTS.is_empty() {
            return;
        }
        for family in ["DejaVu Sans Mono", "Libertinus Serif"] {
            assert!(
                find_family(book, family).is_some(),
                "{family} (embedded allowlist) must be in the book"
            );
        }
    }
}
