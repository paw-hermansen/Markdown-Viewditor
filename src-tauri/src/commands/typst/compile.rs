//! The compile core: `main.typ` + virtual assets → PDF bytes, and the
//! thin `compile_typst_pdf` Tauri command that writes the PDF to the
//! caller's save path (see [`super`] for the module contract).

use typst::foundations::Datetime;
use typst_pdf::{PdfOptions, Timestamp};

use super::fonts::{resolve_svg_fonts, resolve_typst_fonts};
use super::world::{
    civil_datetime, current_unix_secs, font_runtime, format_diagnostics, TypstWorld,
};
use crate::error::AppError;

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

/// Compile the frontend's Typst source and write the PDF to `save_path`.
/// Resolves when the file is written; PDF bytes never cross IPC (only the
/// `main`/`files` inputs and the returned warnings do — asset `files`
/// arrive as base64 strings, mirroring `write_file_binary`).
#[tauri::command]
pub async fn compile_typst_pdf(
    main: String,
    files: Vec<(String, String)>,
    save_path: String,
) -> Result<Vec<String>, AppError> {
    let files: Vec<(String, Vec<u8>)> = files
        .into_iter()
        .map(|(name, base64)| {
            use base64::Engine as _;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(base64.as_bytes())
                .map_err(|e| {
                    AppError::Encoding(format!("invalid base64 for asset {name:?}: {e}"))
                })?;
            Ok((name, bytes))
        })
        .collect::<Result<Vec<_>, AppError>>()?;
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
    use super::super::fonts::{find_family, is_text_family};
    use super::super::world::{civil_datetime, current_unix_secs, font_runtime};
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

    #[test]
    fn checkmark_sentinel_resolves_in_compile() {
        let main = format!("{A4_PREAMBLE}#text(font: (\"__symbols__\"))[\"\u{2610} \u{2611}\"]");
        let (pdf, _) = compile_typst_to_bytes(&main, &[]).unwrap();
        assert!(pdf.starts_with(b"%PDF"));

        // Legacy alias during migration.
        let legacy =
            format!("{A4_PREAMBLE}#text(font: (\"__checkmarks__\"))[\"\u{2610} \u{2611}\"]");
        let (pdf, _) = compile_typst_to_bytes(&legacy, &[]).unwrap();
        assert!(pdf.starts_with(b"%PDF"));
    }

    /// Every generated glyph in the manifest compiles through the embedded
    /// `Viewditor Symbols` subset, and the PDF actually embeds that font.
    #[test]
    fn symbol_glyphs_use_the_embedded_subset_font() {
        use super::super::fonts::APP_SYMBOL_GLYPHS;
        let glyphs: String = APP_SYMBOL_GLYPHS.iter().collect();
        let main = format!(
            "{A4_PREAMBLE}#text(font: (\"__symbols__\"))[#\"{glyphs}\"]\n#list([\"a\"], [\"b\"])"
        );
        let (pdf, warnings) = compile_typst_to_bytes(&main, &[]).unwrap();
        assert!(warnings.is_empty(), "clean fixture: {warnings:?}");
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
            fonts.iter().any(|f| f.contains("ViewditorSymbols")),
            "the embedded ViewditorSymbols subset must be in the PDF: {fonts:?}"
        );
    }

    /// The custom-theme marker fixture (`❄`) routes through `__symbols__`
    /// and resolves to the embedded subset at compile time.
    #[test]
    fn custom_theme_marker_uses_symbol_font() {
        let main = format!(
            "{A4_PREAMBLE}#set list(marker: text(fill: rgb(43, 127, 191), font: (\"__symbols__\"))[#\"❄\"])\n#list([\"one\"], [\"two\"])"
        );
        let (pdf, warnings) = compile_typst_to_bytes(&main, &[]).unwrap();
        assert!(warnings.is_empty(), "clean fixture: {warnings:?}");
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
            fonts.iter().any(|f| f.contains("ViewditorSymbols")),
            "the custom marker must embed ViewditorSymbols: {fonts:?}"
        );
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
        let header = format!(
            "header: context grid(columns: (1fr, auto), gutter: 8pt, {title_cell}, {date_cell})"
        );
        let footer = format!(
            "footer: context align(center, text(size: 8pt, fill: {ink})[#counter(page).display() / #counter(page).final().first()])"
        );
        let main = format!(
            "#set page(paper: \"a4\", margin: (x: 10mm, top: 18mm, bottom: 16mm), fill: rgb(255, 255, 255), {header}, {footer})\nHello.\n"
        );
        let (first, warnings) = compile_typst_to_bytes_at(&main, &[], Some(1_000_000_000)).unwrap();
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
#set list(marker: text(fill: rgb(43, 127, 191), font: ("__symbols__"))[#"❄"])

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
  [#text(font: ("__symbols__"))[#"☐ "]#"todo"],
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
  [#text(font: ("__symbols__"))[#"☑ "]#"done"],
)

#line(length: 100%, stroke: 2.25pt + gradient.linear((rgb(242, 248, 251), 0.00%), (rgb(43, 127, 191), 25.00%), (rgb(242, 248, 251), 100.00%), angle: 0.00deg))

#box(radius: 9.00pt, clip: true, image("a.png", width: 18.00pt)) #box(radius: 9.00pt, clip: true, image("b.png", width: 18.00pt))
"##;
        let png: Vec<u8> = TINY_PNG.to_vec();
        let (pdf, _) = compile_typst_to_bytes(
            main,
            &[
                ("a.png".to_string(), png.clone()),
                ("b.png".to_string(), png),
            ],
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
  [#text(font: ("__symbols__"))[#"☐ "]#"task"],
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

    /// The generated details marker emission (`#text(font:
    /// ("__symbols__"))[#"▼ "]`) compiles against the pinned Typst.
    #[test]
    fn details_marker_emission_compiles() {
        let main = format!("{A4_PREAMBLE}#text(font: (\"__symbols__\"))[#\"▼ \"]#\"Open\"");
        let (pdf, warnings) = compile_typst_to_bytes(&main, &[]).unwrap();
        assert!(pdf.starts_with(b"%PDF"));
        assert!(warnings.is_empty(), "clean fixture: {warnings:?}");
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

    /// Assets cross IPC as base64 strings (the `files` pair's second
    /// element), decoded here — never as JSON number arrays.
    #[tokio::test]
    async fn command_decodes_base64_asset_files() {
        use base64::Engine as _;
        let dir = tempfile::tempdir().unwrap();
        let save_path = dir.path().join("out.pdf");
        let png_b64 = base64::engine::general_purpose::STANDARD.encode(TINY_PNG);
        let warnings = compile_typst_pdf(
            format!("{A4_PREAMBLE}#box(image(\"a.png\", width: 18.00pt))"),
            vec![("a.png".to_string(), png_b64)],
            save_path.to_string_lossy().into_owned(),
        )
        .await
        .unwrap();
        assert!(warnings.is_empty(), "clean fixture: {warnings:?}");
        assert!(std::fs::read(&save_path).unwrap().starts_with(b"%PDF"));
    }

    #[tokio::test]
    async fn command_rejects_invalid_base64_asset_files() {
        let dir = tempfile::tempdir().unwrap();
        let save_path = dir.path().join("out.pdf");
        let err = compile_typst_pdf(
            "x".to_string(),
            vec![("a.png".to_string(), "not base64!".to_string())],
            save_path.to_string_lossy().into_owned(),
        )
        .await
        .unwrap_err();
        assert!(err.to_string().contains("invalid base64"), "{err}");
    }
}
