//! Typst → PDF compilation for the typeset PDF export.
//!
//! The frontend generator (`src/lib/export/typst/`) produces `main.typ` plus
//! virtual asset files and hands them here over IPC together with the final
//! `save_path`; Rust compiles and writes the PDF itself and returns only
//! non-fatal Typst warnings. Contracts (see `.opencode/plans/typst-pdf-export.md`
//! §5.1):
//!
//! - **No bytes over IPC.** Fonts are loaded on this side once per process
//!   (the embedded allowlist in `EMBEDDED_FONTS` first, system fonts as
//!   fallback — mirroring the `FONT_RUNTIME` pattern in `svg.rs`), and the
//!   PDF is written straight
//!   to `save_path`. Tauri command IPC serializes `Vec<u8>` as JSON number
//!   arrays (~4× bloat), so neither fonts nor PDF bytes travel through JS.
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

/// Process-wide font runtime (book + fonts), built once: the embedded
/// allowlist (empty today — see `EMBEDDED_FONTS`) is registered first, then
/// the machine's system fonts. All text — body, code, ballot glyphs —
/// resolves per machine against this book (2026-11-30 Fonts decision,
/// `.opencode/plans/typst-pdf-export.md` §2 — cross-machine wrapping and
/// faces may differ, accepted); generated markup names only allowlisted or
/// book-resolved families, never bare CSS generics.
struct FontRuntime {
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
}

fn font_runtime() -> &'static FontRuntime {
    static FONT_RUNTIME: OnceLock<FontRuntime> = OnceLock::new();
    FONT_RUNTIME.get_or_init(|| {
        let mut fonts = Vec::new();

        // Embedded allowlist first (empty today — see EMBEDDED_FONTS),
        // system fonts after: the whole book is the machine's fonts.
        for &data in EMBEDDED_FONTS {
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
    /// The document's single clock: Unix seconds for "now" (real in
    /// production, pinned by tests for byte-stable output).
    clock: i64,
}

/// Seconds since the Unix epoch for "now" (0 on clock failure — never
/// panics; a wrong metadata date beats a failed export).
fn current_unix_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::SystemTime::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Unix seconds → naive civil date/time (inverse of Hinnant's
/// days-from-civil). No time-crate dependency: this is the only calendar
/// math the export needs.
fn civil_datetime(unix_secs: i64) -> (i32, u8, u8, u8, u8, u8) {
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
    fn new(main: &str, files: &[(String, Vec<u8>)], clock: i64) -> Result<Self, AppError> {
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

/* ───────────────────── SVG font-family resolution ──────────────────── */

/// Concrete stand-ins probed per generic family, most-likely first. These
/// are common system faces; the book scan below is the fallback.
const GENERIC_CANDIDATES: &[(&str, &[&str])] = &[
    (
        "sans",
        &[
            "Arial",
            "Helvetica",
            "Liberation Sans",
            "Nimbus Sans",
            "DejaVu Sans",
            "Noto Sans",
            "Cantarell",
            "Segoe UI",
            "Roboto",
            "Inter",
            "Verdana",
            "Tahoma",
            "Trebuchet MS",
            "Ubuntu",
            "Fira Sans",
            "FreeSans",
            "Open Sans",
        ],
    ),
    (
        "serif",
        &[
            "Times New Roman",
            "Liberation Serif",
            "Nimbus Roman",
            "DejaVu Serif",
            "Noto Serif",
            "Georgia",
            "FreeSerif",
        ],
    ),
    (
        "mono",
        &[
            "Consolas",
            "Liberation Mono",
            "Nimbus Mono PS",
            "DejaVu Sans Mono",
            "Courier New",
            "Ubuntu Mono",
            "Menlo",
        ],
    ),
];

fn generic_kind(name: &str) -> Option<&'static str> {
    match name {
        "sans-serif" | "system-ui" | "ui-sans-serif" | "fantasy" | "cursive" => Some("sans"),
        "serif" | "ui-serif" => Some("serif"),
        "monospace" | "ui-monospace" => Some("mono"),
        _ => None,
    }
}

/// The book's canonical spelling of a family (case-insensitive), if any.
fn find_family(book: &typst::text::FontBook, name: &str) -> Option<String> {
    let lower = name.to_lowercase();
    book.families()
        .map(|(family, _)| family)
        .find(|family| family.to_lowercase() == lower)
        .map(str::to_owned)
}

/// Resolve one generic family to a concrete family in the book. Only
/// families that can carry ordinary text qualify (`is_text_family`) —
/// the name-based needle fallback would otherwise happily match e.g.
/// "Noto Sans Symbols" for `sans`.
fn resolve_generic(kind: &str, book: &typst::text::FontBook) -> Option<String> {
    let candidates = GENERIC_CANDIDATES
        .iter()
        .find(|(k, _)| *k == kind)
        .map(|(_, list)| *list)?;
    for candidate in candidates {
        if let Some(found) = find_family(book, candidate) {
            if is_text_family(book, &found) {
                return Some(found);
            }
        }
    }
    // Last resort: any family whose name carries the generic's flavor.
    // ("serif" must not match the sans families that also spell "sans".)
    let needle = match kind {
        "sans" => "sans",
        "serif" => "serif",
        _ => "mono",
    };
    book.families()
        .map(|(family, _)| family)
        .find(|family| {
            let lower = family.to_lowercase();
            lower.contains(needle)
                && (kind != "serif" || !lower.contains("sans"))
                && (kind != "sans" || !lower.contains("mono"))
                && is_text_family(book, family)
        })
        .map(str::to_owned)
}

/// Rewrite one CSS font-family list: generics become concrete book
/// families, families the book does not have are dropped (a missing name
/// falls back to the default *serif* in Typst's SVG text — worse than a
/// substituted sans), and quoting is normalized away (unquoted
/// multi-word names parse fine in the SVG font-family attribute).
///
/// Two ordering rules keep per-glyph fallback honest (the 2026-12-12
/// bare-Linux wide-space bug): families that cannot carry ordinary text
/// (emoji/symbol families) may stay for their glyphs but never lead — a
/// symbol font leading a text list swallows every space and digit at its
/// own advance — and when the stack resolves to nothing at all, the best
/// available text family (`best_text_family`) is injected so a resolved
/// list is never empty and never symbol-only.
fn resolve_family_list(list: &str, book: &typst::text::FontBook) -> String {
    let unescape = |raw: &str| raw.replace("&quot;", "\"").replace("&apos;", "'");
    let mut text: Vec<String> = Vec::new();
    let mut symbol: Vec<String> = Vec::new();
    let push = |name: String, text: &mut Vec<String>, symbol: &mut Vec<String>| {
        if text
            .iter()
            .chain(symbol.iter())
            .any(|n| n.eq_ignore_ascii_case(&name))
        {
            return;
        }
        if is_text_family(book, &name) {
            text.push(name);
        } else {
            symbol.push(name);
        }
    };
    for raw in unescape(list).split(',') {
        let name = raw.trim().trim_matches('"').trim_matches('\'').trim();
        if name.is_empty() {
            continue;
        }
        if let Some(kind) = generic_kind(&name.to_lowercase()) {
            if let Some(resolved) = resolve_generic(kind, book) {
                push(resolved, &mut text, &mut symbol);
            }
        } else if find_family(book, name).is_some() {
            push(name.to_string(), &mut text, &mut symbol);
        }
    }
    if text.is_empty() {
        if let Some(fallback) = best_text_family(book) {
            text.push(fallback);
        }
    }
    text.extend(symbol);
    text.join(", ")
}

/// Process one attribute-style value (`font-family="…"` or a style
/// fragment); returns None when nothing changed.
fn resolve_family_value(value: &str, book: &typst::text::FontBook) -> Option<String> {
    let resolved = resolve_family_list(value, book);
    (!resolved.is_empty()).then_some(resolved)
}

/// Rewrite every `font-family` in an SVG — as a presentation attribute and
/// inside `style="…"` declarations — against the compile font book. Text
/// whose families all resolve to nothing keeps its original value.
/// True when the book has a true italic/oblique face for `family`.
fn has_italic_face(book: &typst::text::FontBook, family: &str) -> bool {
    // The book keys families by lowercased name (select_family's lookup).
    let key = family.to_lowercase();
    book.select_family(&key).any(|idx| {
        matches!(
            book.info(idx).map(|info| info.variant.style),
            Some(typst::text::FontStyle::Italic | typst::text::FontStyle::Oblique)
        )
    })
}

/// Expand the `__italic__` sentinel used by the preamble's `#show emph`
/// rule. Typst degrades *style* within a family before crossing the font
/// list — a list led by a family without an italic face renders emphasis
/// **upright** (the "italic never renders" bug) — so italic runs may only
/// name families that have a real italic/oblique face. Candidates are the
/// document's own stacks first (a body family with a real italic is the
/// closest match to the viewer's synthesized oblique), then the shared
/// sans preference list. If nothing qualifies, the plain names survive
/// (upright is better than nothing).
fn expand_italic_fonts(names: &[String], book: &typst::text::FontBook) -> Vec<String> {
    let plain: Vec<String> = names
        .iter()
        .filter(|n| !n.eq_ignore_ascii_case("__italic__"))
        .cloned()
        .collect();
    let mut candidates = plain.clone();
    if let Some((_, sans)) = GENERIC_CANDIDATES.iter().find(|(kind, _)| *kind == "sans") {
        candidates.extend(sans.iter().map(|name| name.to_string()));
    }
    let mut out: Vec<String> = Vec::new();
    for candidate in candidates {
        let Some(canonical) = find_family(book, &candidate) else {
            continue;
        };
        if has_italic_face(book, &canonical)
            && !out.iter().any(|n| n.eq_ignore_ascii_case(&canonical))
        {
            out.push(canonical);
        }
        if out.len() >= 3 {
            break;
        }
    }
    if out.is_empty() {
        return plain;
    }
    out
}

/// True when some face of `family` covers every char in `chars` —
/// ballot-box glyphs (`__checkmarks__`) must come from one family, or
/// font fallback picks per glyph and the boxes render at two sizes.
fn covers_chars(book: &typst::text::FontBook, family: &str, chars: &[char]) -> bool {
    let key = family.to_lowercase();
    book.select_family(&key).any(|idx| {
        book.info(idx)
            .map(|info| chars.iter().all(|c| info.coverage.contains(*c as u32)))
            .unwrap_or(false)
    })
}

/// Probe for "this family can carry ordinary text": one face must cover
/// Latin letters, a blank and a digit. Symbol/emoji-only families
/// (Noto Color Emoji & co.) cover blanks and digits — for keycap
/// sequences — but no letters: leading a text list with one poisons every
/// space and digit at the symbol font's advance (the 1.245em emoji
/// spacing seen on bare-Linux exports) while letters fall back elsewhere.
const TEXT_PROBE: &[char] = &['a', 'A', '0', ' '];

/// True when some face of `family` covers the whole [`TEXT_PROBE`].
fn is_text_family(book: &typst::text::FontBook, family: &str) -> bool {
    covers_chars(book, family, TEXT_PROBE)
}

/// The best family for ordinary text when the requested stack resolves to
/// nothing at all (bare systems where every sampled name is missing):
/// the generic preference lists in order — sans, serif, mono — then the
/// first book family that can carry text. Guarantees a resolved list is
/// never empty and never led by a symbol-only family.
fn best_text_family(book: &typst::text::FontBook) -> Option<String> {
    for kind in ["sans", "serif", "mono"] {
        if let Some(resolved) = resolve_generic(kind, book) {
            return Some(resolved);
        }
    }
    book.families()
        .map(|(family, _)| family)
        .find(|family| is_text_family(book, family))
        .map(str::to_owned)
}

/// Expand the `__checkmarks__` sentinel: candidate families first (the
/// document's own stacks, then the embedded code face, then a cross-platform
/// symbol list), keeping only those covering every required glyph. The
/// embedded DejaVu Sans Mono covers U+2610–2612 and leads the symbol list so
/// ☐ and ☑ come from one deterministic family whenever it is in the book.
/// Empty input list falls back to the plain names (size mismatch beats
/// missing glyphs).
fn expand_symbol_fonts(
    names: &[String],
    chars: &[char],
    book: &typst::text::FontBook,
) -> Vec<String> {
    const CANDIDATES: &[&str] = &[
        "DejaVu Sans Mono",
        "DejaVu Sans",
        "Segoe UI Symbol",
        "Apple Symbols",
        "Noto Sans Symbols 2",
        "Noto Sans Symbols",
        "FreeSans",
        "Arial Unicode MS",
        "Segoe UI",
    ];
    let plain: Vec<String> = names
        .iter()
        .filter(|n| !n.eq_ignore_ascii_case("__checkmarks__"))
        .cloned()
        .collect();
    let mut candidates = plain.clone();
    candidates.extend(CANDIDATES.iter().map(|name| name.to_string()));
    let mut out: Vec<String> = Vec::new();
    for candidate in candidates {
        let Some(canonical) = find_family(book, &candidate) else {
            continue;
        };
        if covers_chars(book, &canonical, chars)
            && !out.iter().any(|n| n.eq_ignore_ascii_case(&canonical))
        {
            out.push(canonical);
        }
        if out.len() >= 2 {
            break;
        }
    }
    if out.is_empty() {
        return plain;
    }
    out
}

fn resolve_svg_fonts(svg: &str, book: &typst::text::FontBook) -> String {
    let mut out = String::with_capacity(svg.len());
    let mut rest = svg;
    'scan: while let Some(start) = rest.find("font-family") {
        let (head, tail) = rest.split_at(start);
        let after = &tail["font-family".len()..];
        let attr_form = after.starts_with('=');
        let decl_form = after.starts_with(':');
        if !attr_form && !decl_form {
            // Not a declaration (e.g. a longer attribute name) — copy on.
            out.push_str(head);
            out.push_str("font-family");
            rest = after;
            continue 'scan;
        }
        out.push_str(head);
        if attr_form {
            // Presentation attribute: font-family="…"
            let stripped = &after[1..];
            let quoted = stripped.starts_with('"');
            let stripped = if quoted { &stripped[1..] } else { stripped };
            let end = stripped.find('"').unwrap_or(stripped.len());
            let value = &stripped[..end];
            match resolve_family_value(value, book) {
                Some(resolved) => out.push_str(&format!("font-family=\"{resolved}\"")),
                None => out.push_str(&tail[..(tail.len() - stripped.len() + end + 1)]),
            }
            rest = &stripped[end + 1..];
        } else {
            // Declaration inside a style attribute: font-family:…;|""
            let value_area = &after[1..];
            let end = value_area.find([';', '"']).unwrap_or(value_area.len());
            let value = &value_area[..end];
            match resolve_family_value(value, book) {
                Some(resolved) => out.push_str(&format!("font-family:{resolved}")),
                None => out.push_str(&tail[..(tail.len() - value_area.len() + end)]),
            }
            rest = &value_area[end..];
        }
    }
    out.push_str(rest);
    out
}

/// Rewrite every `font:` list in generated Typst source against the
/// compile font book. Typst's document text engine, like its SVG text,
/// falls back to the *default serif* when a named family is missing and
/// matches CSS generics literally — so the viewer-resolved body/code
/// stacks must be pruned/resolved to families the book actually has.
///
/// Only `font:` occurrences outside string literals are rewritten: code
/// block contents are string literals (quotes are `\"`-escaped there), so
/// user code samples containing `font: (…)` are never touched.
fn resolve_typst_fonts(main: &str, book: &typst::text::FontBook) -> String {
    let mut replacements: Vec<(usize, usize, String)> = Vec::new();
    let mut in_string = false;
    let bytes = main.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let c = bytes[i];
        if in_string {
            if c == b'\\' {
                i += 2;
                continue;
            }
            if c == b'"' {
                in_string = false;
            }
            i += 1;
            continue;
        }
        if c == b'"' {
            in_string = true;
            i += 1;
            continue;
        }
        if main[i..].starts_with("font:") {
            let value_start = i + "font:".len();
            let mut j = value_start;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            let (value_end, names) = parse_font_value(main, j);
            if value_end > j && !names.is_empty() {
                let resolved: Vec<String> =
                    if names.iter().any(|n| n.eq_ignore_ascii_case("__italic__")) {
                        expand_italic_fonts(&names, book)
                    } else if names
                        .iter()
                        .any(|n| n.eq_ignore_ascii_case("__checkmarks__"))
                    {
                        expand_symbol_fonts(&names, &['\u{2610}', '\u{2611}'], book)
                    } else {
                        resolve_family_list(&names.join(", "), book)
                            .split(", ")
                            .filter(|part| !part.is_empty())
                            .map(|part| part.to_string())
                            .collect()
                    };
                if !resolved.is_empty() {
                    let quoted: Vec<String> = resolved
                        .iter()
                        .map(|name| format!("\"{}\"", name.replace('"', "\\\"")))
                        .collect();
                    let replacement = format!("font: ({})", quoted.join(", "));
                    replacements.push((i, value_end, replacement));
                    i = value_end;
                    continue;
                }
            }
        }
        i += 1;
    }

    if replacements.is_empty() {
        return main.to_string();
    }
    let mut out = String::with_capacity(main.len());
    let mut last = 0;
    for (start, end, replacement) in replacements {
        out.push_str(&main[last..start]);
        out.push_str(&replacement);
        last = end;
    }
    out.push_str(&main[last..]);
    out
}

/// Parse a `font:` value at `start`: either `("A", "B")` or `"A"`.
/// Returns the end offset and the family names.
fn parse_font_value(main: &str, start: usize) -> (usize, Vec<String>) {
    let bytes = main.as_bytes();
    if start >= bytes.len() {
        return (start, Vec::new());
    }
    let mut names = Vec::new();
    if bytes[start] == b'(' {
        let mut i = start + 1;
        while i < bytes.len() && bytes[i] != b')' {
            if bytes[i] == b'"' {
                let (end, name) = parse_quoted(main, i);
                names.push(name);
                i = end;
            } else {
                i += 1;
            }
        }
        return ((i + 1).min(bytes.len()), names);
    }
    if bytes[start] == b'"' {
        let (end, name) = parse_quoted(main, start);
        return (end, vec![name]);
    }
    (start, Vec::new())
}

/// Parse a Typst string literal starting at the opening quote; returns the
/// offset after the closing quote and the unescaped value.
fn parse_quoted(main: &str, start: usize) -> (usize, String) {
    let bytes = main.as_bytes();
    let mut i = start + 1;
    let mut value = String::new();
    while i < bytes.len() {
        match bytes[i] {
            b'\\' if i + 1 < bytes.len() => {
                // The escaped unit is a whole char — a byte cast here turns
                // multi-byte UTF-8 into mojibake and skips mid-sequence.
                let ch = main[i + 1..].chars().next().unwrap();
                value.push(ch);
                i += 1 + ch.len_utf8();
            }
            b'"' => return (i + 1, value),
            _ => {
                value.push(main[i..].chars().next().unwrap());
                i += main[i..].chars().next().unwrap().len_utf8();
            }
        }
    }
    (i, value)
}

/// Compile `main` (with optional virtual asset `files`) to PDF bytes plus any
/// non-fatal Typst warnings. Pure — no filesystem or IPC. Stamps the real
/// generation time (`compile_typst_to_bytes_at` pins the clock for
/// byte-stable tests).
pub fn compile_typst_to_bytes(
    main: &str,
    files: &[(String, Vec<u8>)],
) -> Result<(Vec<u8>, Vec<String>), AppError> {
    compile_typst_to_bytes_at(main, files, None)
}

/// `compile_typst_to_bytes` with an injectable clock: `unix_secs: None`
/// stamps the real current time (production); `Some(secs)` pins every clock
/// (`datetime.today()`, PDF Created/Modified) so repeated compiles are
/// byte-identical (tests, snapshot tooling).
pub fn compile_typst_to_bytes_at(
    main: &str,
    files: &[(String, Vec<u8>)],
    unix_secs: Option<i64>,
) -> Result<(Vec<u8>, Vec<String>), AppError> {
    let clock = unix_secs.unwrap_or_else(current_unix_secs);
    // Document text and SVG text must both name families the book has:
    // missing names and CSS generics fall back to the default *serif* in
    // Typst (§5.5 / font-resolution contract). Prune and resolve first.
    let main = resolve_typst_fonts(main, &font_runtime().book);
    let main = main.as_str();

    // SVG text must name families the book actually has (§5.5): resolve
    // CSS generics and unknown names against the real font book first.
    let book = &font_runtime().book;
    let files: Vec<(String, Vec<u8>)> = files
        .iter()
        .map(|(name, bytes)| {
            if name.ends_with(".svg") {
                if let Ok(svg) = std::str::from_utf8(bytes) {
                    let resolved = resolve_svg_fonts(svg, book);
                    return (name.clone(), resolved.into_bytes());
                }
            }
            (name.clone(), bytes.clone())
        })
        .collect();

    let world = TypstWorld::new(main, &files, clock)?;

    let warned = typst::compile(&world);
    let warnings: Vec<String> = warned
        .warnings
        .iter()
        .map(|diag| diag.message.to_string())
        .collect();
    let document = warned.output.map_err(|diags| {
        AppError::Encoding(format!(
            "typst compile error: {}",
            format_diagnostics(&diags)
        ))
    })?;

    // `Smart::Auto` ident/creator derive from the document; the timestamp is
    // the same injectable clock `today()` reads — real generation time in
    // production (truthful PDF properties), pinned under test.
    let (year, month, day, hour, minute, second) = civil_datetime(clock);
    let stamp = Datetime::from_ymd_hms(year, month, day, hour, minute, second)
        .ok_or_else(|| AppError::Encoding("invalid generation timestamp".into()))?;
    let options = PdfOptions {
        timestamp: Some(Timestamp::new_utc(stamp)),
        ..PdfOptions::default()
    };

    let pdf = typst_pdf::pdf(&document, &options).map_err(|diags| {
        AppError::Encoding(format!(
            "typst PDF export error: {}",
            format_diagnostics(&diags)
        ))
    })?;
    Ok((pdf, warnings))
}

/// Remove the Print flow's leftover PDF previews on exit (best-effort).
///
/// Previews live at `<cache dir>/markdown-viewditor/print-preview-*.pdf` —
/// the paths `src/lib/export/print-preview.ts` writes (one write-once file
/// per print, so file-watching PDF viewers never see a mid-session
/// overwrite). Keep the dir + prefix in sync: they hold document content
/// and must not outlive the session.
pub fn sweep_print_preview(app: &tauri::AppHandle) {
    use tauri::Manager;
    let Ok(cache) = app.path().cache_dir() else {
        return;
    };
    let dir = cache.join("markdown-viewditor");
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("print-preview") && name.ends_with(".pdf") {
            let _ = std::fs::remove_file(entry.path());
        }
    }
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
    // The save dialog always hands back an existing directory, but the
    // Print flow writes into a cache subdirectory that may not exist yet.
    if let Some(parent) = std::path::Path::new(&save_path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(AppError::Io)?;
        }
    }
    std::fs::write(&save_path, &pdf).map_err(AppError::Io)?;
    Ok(warnings)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real 1×1 PNG for asset embedding.
    const TINY_PNG: &[u8] = &[
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90,
        0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8,
        0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0xc9, 0xfe, 0x92, 0xef, 0x00, 0x00, 0x00,
        0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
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

    /// `#emph` must embed a *true italic/oblique face*: Typst degrades
    /// style within the first family before crossing the font list, so a
    /// list led by an italic-less family (Cantarell) renders emphasis
    /// upright. The `__italic__` sentinel expansion exists for this.
    #[test]
    fn emph_renders_with_an_italic_face() {
        let main = format!(
            "{A4_PREAMBLE}#show emph: it => text(style: \"italic\", font: (\"__italic__\", \"Cantarell\"))[it.body]\nHello #emph[world]"
        );
        let (pdf, _) = compile_typst_to_bytes(&main, &[]).unwrap();
        let doc = lopdf::Document::load_mem(&pdf).unwrap();
        let mut fonts = vec![];
        for obj in doc.objects.values() {
            if let Ok(dict) = obj.as_dict() {
                if let Ok(lopdf::Object::Name(n)) = dict.get(b"BaseFont") {
                    fonts.push(String::from_utf8_lossy(n).to_string());
                }
            }
        }
        assert!(
            fonts
                .iter()
                .any(|f| f.contains("Italic") || f.contains("Oblique")),
            "emphasis did not embed an italic face: {fonts:?}"
        );
        // The italic face must come from the expanded list, never from the
        // default-font serif fallback path.
        assert!(
            !fonts.iter().any(|f| f.contains("LibertinusSerif")
                && (f.contains("Italic") || f.contains("Oblique"))),
            "emphasis fell back to the default serif italic: {fonts:?}"
        );
    }

    /// `__checkmarks__` must resolve to a family covering BOTH ballot-box
    /// glyphs — per-glyph fallback rendered ☑ much larger than ☐.
    #[test]
    fn checkmark_fonts_cover_both_glyphs() {
        let book = &font_runtime().book;
        let chars = ['\u{2610}', '\u{2611}'];
        let expanded = expand_symbol_fonts(&["__checkmarks__".to_string()], &chars, book);
        assert!(
            !expanded.is_empty(),
            "no family covers both ballot-box glyphs"
        );
        for family in &expanded {
            assert!(
                covers_chars(book, family, &chars),
                "{family} misses a glyph"
            );
        }
        // The embedded code face covers U+2610–2612 and leads the symbol
        // candidates, so when it is in the book (the A allowlist) ☐ and ☑
        // come from one deterministic family on every machine.
        if find_family(book, "DejaVu Sans Mono").is_some() {
            assert_eq!(
                expanded.first().map(String::as_str),
                Some("DejaVu Sans Mono"),
                "the embedded code face must win the symbol candidates"
            );
        }
    }

    #[test]
    fn checkmark_sentinel_resolves_in_compile() {
        let main = format!("{A4_PREAMBLE}#text(font: (\"__checkmarks__\"))[\"\u{2610} \u{2611}\"]");
        let (pdf, _) = compile_typst_to_bytes(&main, &[]).unwrap();
        assert!(pdf.starts_with(b"%PDF"));
    }

    #[test]
    fn italic_font_expansion_only_names_italic_families() {
        let book = &font_runtime().book;
        let expanded =
            expand_italic_fonts(&["__italic__".to_string(), "Cantarell".to_string()], book);
        assert!(
            !expanded.is_empty(),
            "sans preference list found no italic face"
        );
        for family in &expanded {
            assert!(has_italic_face(book, family), "{family} has no italic face");
        }
        // No sentinel, no italic-less families survive.
        assert!(expanded
            .iter()
            .all(|f| f != "Cantarell" || has_italic_face(book, "Cantarell")));
        assert!(expanded.iter().all(|f| f != "__italic__"));
    }

    /// Adjacent boxed images must lay out *inline* (same baseline, side by
    /// side). Bare `#image` block-izes in Typst flow — the "two squares not
    /// on one line" and "linebreaks around the inline SVG" regressions.
    #[test]
    fn boxed_images_lay_out_inline() {
        let png: Vec<u8> = TINY_PNG.to_vec();
        let main = format!(
            "{A4_PREAMBLE}text #box(image(\"a.png\", width: 18.00pt)) #box(image(\"b.png\", width: 18.00pt)) tail"
        );
        let (pdf, _) = compile_typst_to_bytes(
            &main,
            &[
                ("a.png".to_string(), png.clone()),
                ("b.png".to_string(), png),
            ],
        )
        .unwrap();
        let mut doc = lopdf::Document::load_mem(&pdf).unwrap();
        let mut draws: Vec<(f64, f64)> = Vec::new();
        for obj in doc.objects.values_mut() {
            if let lopdf::Object::Stream(stream) = obj {
                let _ = stream.decompress();
                if let Ok(text) = std::str::from_utf8(&stream.content) {
                    for line in text.lines() {
                        let line = line.trim();
                        if !line.ends_with("Do") {
                            continue;
                        }
                        let nums: Vec<f64> = line
                            .split_whitespace()
                            .filter_map(|w| w.parse::<f64>().ok())
                            .collect();
                        if nums.len() >= 5 {
                            draws.push((nums[4], nums[5]));
                        }
                    }
                }
            }
        }
        assert_eq!(draws.len(), 2, "expected two image draws: {draws:?}");
        let [(x1, y1), (x2, y2)] = draws[..] else {
            unreachable!()
        };
        assert!((y1 - y2).abs() < 1.0, "stacked, not inline: {draws:?}");
        assert!(x2 > x1, "not side by side: {draws:?}");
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
        let (first, _) = compile_typst_to_bytes_at(&main, &[], Some(1_000_000_000)).unwrap();
        let (second, _) = compile_typst_to_bytes_at(&main, &[], Some(1_000_000_000)).unwrap();
        assert_eq!(first, second);
    }

    /// The "Header & footer" furniture the frontend generator emits
    /// (`typst/theme.ts#pageFurniture`) must compile clean against the
    /// pinned Typst and stay byte-stable: the header date reads
    /// `datetime.today()` — the injectable clock above — never a
    /// generator-side date. Mirrors the TS emission byte for byte.
    #[test]
    fn header_footer_furniture_compiles_and_is_byte_stable() {
        let ink = "rgb(0, 0, 0)";
        let title = "Doc Title";
        let title_cell = format!("text(size: 8pt, fill: {ink})[#\"{title}\"]");
        let date_cell = format!(
            "align(right, text(size: 8pt, fill: {ink})[#datetime.today().display(\"[year]-[month]-[day]\")])"
        );
        let header =
            format!("header: context grid(columns: (1fr, auto), gutter: 8pt, {title_cell}, {date_cell})");
        let footer = format!(
            "footer: context align(center, text(size: 8pt, fill: {ink})[#counter(page).display() / #counter(page).final().first()])"
        );
        let main = format!(
            "#set page(paper: \"a4\", margin: (x: 10mm, top: 18mm, bottom: 16mm), fill: rgb(255, 255, 255), {header}, {footer})\nHello.\n"
        );
        let (first, warnings) =
            compile_typst_to_bytes_at(&main, &[], Some(1_000_000_000)).unwrap();
        assert!(warnings.is_empty(), "clean fixture: {warnings:?}");
        let (second, _) = compile_typst_to_bytes_at(&main, &[], Some(1_000_000_000)).unwrap();
        assert_eq!(first, second);
    }

    /// The PDF's Created/Modified metadata carries the generation instant —
    /// 2001-09-09 01:46:40 UTC for the pinned clock, and the real date for
    /// the production clock (the "everything says 1970" regression).
    #[test]
    fn metadata_records_generation_time() {
        let main = format!("{A4_PREAMBLE}Stamped.");
        let mut dates = Vec::new();
        for clock in [Some(1_000_000_000), None] {
            let (pdf, _) = compile_typst_to_bytes_at(&main, &[], clock).unwrap();
            let mut doc = lopdf::Document::load_mem(&pdf).unwrap();
            let mut raw = pdf.clone();
            for obj in doc.objects.values_mut() {
                if let lopdf::Object::Stream(stream) = obj {
                    let _ = stream.decompress();
                    raw.extend_from_slice(&stream.content);
                }
            }
            let text = String::from_utf8_lossy(&raw).into_owned();
            dates.push(text);
        }
        // Pinned: the metadata names 2001-09-09 (PDF `D:20010909…` or XMP
        // `2001-09-09T…`).
        assert!(
            dates[0].contains("20010909") || dates[0].contains("2001-09-09"),
            "pinned clock missing from metadata"
        );
        // Production: the metadata names today, never the 1970 epoch.
        let (year, month, day, ..) = civil_datetime(current_unix_secs());
        let today = format!("{year:04}-{month:02}-{day:02}");
        assert!(
            dates[1].contains(&today) || dates[1].contains(&today.replace('-', "")),
            "real generation date {today} missing from metadata"
        );
        assert!(
            !dates[1].contains("1970-01-01"),
            "epoch date leaked into metadata"
        );
    }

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

    /// The generator's table shape (fractional tracks + stroke + header
    /// fill closure) must be valid Typst 0.15 — `table` has no `width`
    /// parameter, so full width comes from `fr` tracks.
    #[test]
    fn table_emission_shape_compiles() {
        let main = format!(
            "{A4_PREAMBLE}#table(\n  columns: (5fr, 10fr),\n  stroke: 0.75pt + rgb(\"#808080\"),\n  fill: (x, y) => if y == 0 {{ rgb(\"#f0f0f0\") }},\n  align: (center, end),\n  table.header(\n    [#\"A\"],\n    [#\"B\"],\n  ),\n  [#\"1\"],\n  [#\"2\"],\n)"
        );
        let (pdf, warnings) = compile_typst_to_bytes(&main, &[]).unwrap();
        assert!(pdf.starts_with(b"%PDF"), "{warnings:?}");
    }

    /// The theme-chrome emissions of the frontend generator
    /// (`src/lib/export/typst/` — quote cards, gradient bars, themed list
    /// markers/spacing, clipped image boxes) must compile clean against
    /// the pinned Typst. Mirrors the TS emission byte for byte.
    #[test]
    fn theme_chrome_emissions_compile() {
        let main = r##"#set page(paper: "a4", margin: 10mm)
#show quote.where(block: true): set pad(x: 0pt)
#show strong: set text(fill: rgb(43, 127, 191))
#show emph: it => text(style: "italic", font: ("__italic__"), fill: rgb(120, 130, 140))[#it.body]
#show heading.where(level: 1): set text(size: 24.00pt, font: ("DejaVu Serif"), tracking: 0.60pt)
#show heading.where(level: 1): it => [#it#v(0.35em)#line(length: 100%, stroke: 2.25pt + gradient.linear((rgb("#f2f8fb"), 0.00%), (rgb("#2b7fbf"), 100.00%), angle: 0.00deg))]
#show raw.where(block: true): it => block(width: 100%, fill: rgb("#161b22"), stroke: 0.75pt + rgb("#d3e3ee"), inset: 12.00pt, radius: 9.00pt, it)
#set list(marker: text(fill: rgb(43, 127, 191))[#"❄"])

= #"Winter"

#block(fill: rgb(255, 255, 255, 55%), stroke: (left: 3.00pt + rgb("#e8f2fa")), radius: 9.00pt, inset: (x: 13.50pt, y: 9.00pt))[
  #quote(block: true)[
    #"one"
  ]
]

#list(
  tight: true,
  spacing: 4.80pt,
  marker: [],
  [#text(font: ("__checkmarks__"))[#"☐ "]#"todo"],
)

#list(
  tight: true,
  spacing: 4.80pt,
  [#"a"],
)

#enum(
  tight: true,
  spacing: 4.80pt,
  numbering: n => [],
  [#text(font: ("__checkmarks__"))[#"☑ "]#"done"],
)

#line(length: 100%, stroke: 2.25pt + gradient.linear((rgb(242, 248, 251), 0.00%), (rgb(43, 127, 191), 25.00%), (rgb(242, 248, 251), 100.00%), angle: 0.00deg))

#box(radius: 9.00pt, clip: true, image("a.png", width: 18.00pt)) #box(radius: 9.00pt, clip: true, image("b.png", width: 18.00pt))
"##;
        let png: Vec<u8> = TINY_PNG.to_vec();
        let (pdf, _) = compile_typst_to_bytes(
            main,
            &[("a.png".to_string(), png.clone()), ("b.png".to_string(), png)],
        )
        .unwrap();
        assert!(pdf.starts_with(b"%PDF"));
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
#set text(font: ("DejaVu Sans", "DejaVu Sans Mono"), size: 12.00pt, fill: rgb("#c9d1d9"))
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
#show heading.where(level: 1): it => [#it#v(0.35em)#line(length: 100%, stroke: 0.75pt + rgb("#30363d"))]
#show emph: it => text(style: "italic", font: ("__italic__", "DejaVu Sans"))[#it.body]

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

"Hello " #emph[#"world"] #" " #highlight(fill: rgb("#ffff00"))[#text(fill: rgb("#000000"))[#"m"]] #" " #strong[#"!"] #" and " #link("https://example.com")[#"x"] #" and " #link(<title>)[#"y"] #" and " #raw("code") #" and " #box(stroke: 0.5pt, radius: 2pt, inset: (x: 3pt, y: 1pt), baseline: 2pt)[#"Ctrl"] #" and " #super[#"2"]#sub[#"3"]

#block(stroke: (left: 3.00pt + rgb("#30363d")))[
  #quote(block: true)[
    #"quoted"
  ]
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
  [#text(font: ("__checkmarks__"))[#"☐ "]#"task"],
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
  #text(font: ("DejaVu Sans Mono"), size: 0.9em, fill: rgb("#000000"))[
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

    #[test]
    fn resolves_svg_font_families_against_the_book() {
        let book = &font_runtime().book;

        // Generics become a concrete book family (never a generic, which
        // Typst's SVG font selection matches literally → serif fallback).
        let sans = resolve_family_list("sans-serif", book);
        assert!(!sans.is_empty(), "a sans family must resolve");
        assert!(
            !sans.contains("serif"),
            "must not resolve to a serif: {sans}"
        );
        assert_ne!(sans, "sans-serif");

        // Unknown concrete families are dropped; known ones kept in order.
        // The known family is taken from this machine's book: the contract
        // is the rule (drop unknown, keep known), not any particular family
        // — DejaVu Sans Mono, which older revisions of this test hardcoded,
        // does not exist on Windows/macOS runners and resolved to the
        // injected best-text family there.
        let known = font_runtime()
            .book
            .families()
            .map(|(family, _)| family)
            .find(|family| is_text_family(book, family))
            .expect("the font book must carry some text family")
            .to_string();
        let mixed = resolve_family_list(&format!("\"NoSuchFont Xyz\", \"{known}\""), book);
        assert_eq!(mixed, known);

        // The user's exact label list resolves to a usable sans chain.
        let c4 = resolve_family_list("\"Open Sans\", sans-serif", book);
        assert!(!c4.is_empty());
        assert!(!c4.contains("sans-serif"));
    }

    #[test]
    fn rewrites_font_family_attributes_and_style_declarations() {
        let book = &font_runtime().book;
        let svg = "<svg><text font-family=\"&quot;Open Sans&quot;, sans-serif\">a</text>\
                   <text style=\"fill:#fff;font-family:sans-serif\" font-size=\"1px\">b</text></svg>";
        let out = resolve_svg_fonts(svg, book);
        assert!(!out.contains("sans-serif"), "no generic may survive: {out}");
        assert!(out.contains("font-family="));
        assert!(out.contains("font-family:"));
    }

    /// The escaped unit after a backslash is a whole char: the old byte cast
    /// turned multi-byte UTF-8 into mojibake and skipped mid-sequence.
    #[test]
    fn parse_quoted_keeps_multibyte_escapes_intact() {
        let src = r#""a\"é\中"tail"#;
        let (end, value) = parse_quoted(src, 0);
        assert_eq!(value, "a\"é中");
        assert!(src[end..].starts_with("tail"), "end offset {end}");
    }

    /// The reported bug end-to-end: labels asking for "Open Sans",
    /// sans-serif must come out as a sans font in the PDF, never the
    /// default serif fallback (which renders visibly smaller).
    #[test]
    fn svg_label_fonts_never_fall_back_to_serif() {
        for family in ["\"Open Sans\", sans-serif", "sans-serif"] {
            let svg = format!(
                "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"400\" height=\"40\" viewBox=\"0 0 400 40\"><text x=\"10\" y=\"25\" font-family=\"{}\" font-size=\"18\">Hx</text></svg>",
                family.replace('"', "&quot;")
            );
            let files = vec![("t.svg".to_string(), svg.into_bytes())];
            let (pdf, _) =
                compile_typst_to_bytes("#image(\"t.svg\", width: 400pt)", &files).unwrap();
            let doc = lopdf::Document::load_mem(&pdf).unwrap();
            let mut fonts = vec![];
            for obj in doc.objects.values() {
                if let Ok(dict) = obj.as_dict() {
                    if let Ok(lopdf::Object::Name(n)) = dict.get(b"BaseFont") {
                        fonts.push(String::from_utf8_lossy(n).to_string());
                    }
                }
            }
            assert!(
                fonts.iter().all(|f| !f.contains("LibertinusSerif")),
                "sans request rendered serif for {family:?}: {fonts:?}"
            );
        }
    }

    #[test]
    fn resolves_typst_font_lists_against_the_book() {
        let book = &font_runtime().book;

        // Generics and unknown families never survive into the source.
        let out = resolve_typst_fonts(
            "#set text(font: (\"NoSuch Font\", \"sans-serif\"), size: 10pt)",
            book,
        );
        assert!(!out.contains("sans-serif"), "{out}");
        assert!(!out.contains("NoSuch Font"), "{out}");
        assert!(out.contains("font: ("), "{out}");
        assert!(out.contains("size: 10pt"), "{out}");

        // String literals (code blocks, body text) are never rewritten.
        let raw = "#raw(\"font: (\\\"X\\\")\")\n\"font: (\\\"Y\\\")\"";
        assert_eq!(resolve_typst_fonts(raw, book), raw);
    }

    /// The 2026-12-12 bare-Linux wide-space bug, pinned at the source
    /// level: a symbol/emoji-only family (Noto Color Emoji covers blanks
    /// and digits for keycap sequences but no letters) can be the only
    /// survivor of a sampled stack on a minimal system — and then every
    /// space and digit renders at the symbol font's 1.245em advance while
    /// letters fall back elsewhere. A resolved text list must always lead
    /// with a family that can carry ordinary text.
    #[test]
    fn text_lists_always_lead_with_a_text_family() {
        let book = &font_runtime().book;
        for list in [
            "NoSuch Font",
            "NoSuch Font, Another Missing",
            "Noto Color Emoji",
            "Noto Sans Symbols, NoSuch Font",
        ] {
            let resolved = resolve_family_list(list, book);
            let first = resolved.split(", ").next().unwrap_or_default();
            assert!(
                is_text_family(book, first),
                "{list:?} resolved to a list that does not lead with a text family: {resolved:?}"
            );
        }
    }

    /// A symbol-only family may stay in the list for its glyphs (emoji
    /// still render through it) — but only behind a text family, never
    /// in front where it would swallow spaces and digits.
    #[test]
    fn symbol_only_families_never_lead_a_text_list() {
        let book = &font_runtime().book;
        let symbol_only = book
            .families()
            .map(|(family, _)| family)
            .find(|family| {
                !is_text_family(book, family)
                    && covers_chars(book, family, &['\u{2610}', '\u{2713}', '\u{2764}'])
            });
        let Some(symbol) = symbol_only else {
            // No symbol-only family on this machine — the leading-family
            // guarantee is pinned by text_lists_always_lead_with_a_text_family.
            return;
        };
        let resolved = resolve_family_list(&format!("{symbol}, NoSuch Font"), book);
        let parts: Vec<&str> = resolved.split(", ").collect();
        assert!(
            parts.len() >= 2 && is_text_family(book, parts[0]),
            "symbol family must sit behind a text family: {resolved:?}"
        );
        assert_eq!(parts[parts.len() - 1], symbol, "symbol family must be last: {resolved:?}");
    }

    /// Same guarantee through the full source rewriter (the path the
    /// generator's `#set text(font: …)` takes).
    #[test]
    fn typst_font_lists_never_lead_with_a_symbol_family() {
        let book = &font_runtime().book;
        let out = resolve_typst_fonts(
            "#set text(font: (\"Noto Color Emoji\", \"NoSuch Sans\"), size: 11pt)",
            book,
        );
        let after = &out[out.find("font: (").unwrap() + "font: (".len()..];
        let first = after.split([',', ')']).next().unwrap_or_default();
        let first = first.trim().trim_matches('"');
        assert!(
            is_text_family(book, first),
            "rewritten list does not lead with a text family: {out}"
        );
    }

    /// The reported wide-space regression end-to-end (bare Linux,
    /// 2026-12-12): with a symbol/emoji-only family surviving name
    /// resolution, spaces and digits were shaped from it — every gap at
    /// the emoji font's 1.245em advance — and its subset showed up in the
    /// PDF. After the fix a plain sentence resolves to a leading text
    /// family, so the emoji family contributes nothing and must not be
    /// embedded at all (emoji glyphs themselves still arrive through the
    /// trailing list entry when the text contains any).
    #[test]
    fn spaces_and_digits_never_come_from_a_symbol_font() {
        let book = &font_runtime().book;
        let has_symbol_emoji = find_family(book, "Noto Color Emoji")
            .map(|canonical| !is_text_family(book, &canonical))
            .unwrap_or(false);
        if !has_symbol_emoji {
            // The poisoning family is not installed here; the ordering
            // guarantee is pinned by text_lists_always_lead_with_a_text_family.
            return;
        }
        let main = "#set text(font: (\"Noto Color Emoji\", \"NoSuch Sans\"), size: 10.5pt)\nHello 123 world";
        let (pdf, _) = compile_typst_to_bytes(main, &[]).unwrap();
        let doc = lopdf::Document::load_mem(&pdf).unwrap();
        let mut fonts = vec![];
        for obj in doc.objects.values() {
            if let Ok(dict) = obj.as_dict() {
                if let Ok(lopdf::Object::Name(n)) = dict.get(b"BaseFont") {
                    fonts.push(String::from_utf8_lossy(n).to_string());
                }
            }
        }
        assert!(
            fonts.iter().all(|f| !f.contains("ColorEmoji")),
            "spaces/digits were shaped from the emoji font: {fonts:?}"
        );
    }

    /// Body text asking for a missing family + a generic must render in a
    /// usable font — never the default serif fallback.
    #[test]
    fn body_font_never_falls_back_to_serif() {
        let (pdf, _) = compile_typst_to_bytes(
            "#set text(font: (\"NoSuch Font\", \"sans-serif\"), size: 11pt)\nHello",
            &[],
        )
        .unwrap();
        let doc = lopdf::Document::load_mem(&pdf).unwrap();
        let mut fonts = vec![];
        for obj in doc.objects.values() {
            if let Ok(dict) = obj.as_dict() {
                if let Ok(lopdf::Object::Name(n)) = dict.get(b"BaseFont") {
                    fonts.push(String::from_utf8_lossy(n).to_string());
                }
            }
        }
        assert!(
            fonts.iter().all(|f| !f.contains("LibertinusSerif")),
            "sans request rendered serif: {fonts:?}"
        );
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
