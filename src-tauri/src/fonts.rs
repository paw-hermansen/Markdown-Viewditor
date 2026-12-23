//! The one system-font scan per process, shared by every font consumer.
//!
//! Two font runtimes used to call `fontdb::Database::load_system_fonts()`
//! independently — the Typst compile font book (`commands/typst/world.rs`)
//! and the usvg/resvg rasterizer (`commands/svg.rs`) — paying the scan
//! twice and keeping two whole databases alive. They now derive their
//! views from this single loaded database (the `fontdb` crate is one
//! instance across the binary: typst's usvg line and the direct
//! dependency share 0.23, see `Cargo.toml`).
//!
//! The generic-family fixup (below) runs as part of the one-time load: it
//! only re-points fontdb's `sans-serif`/`serif`/`monospace` alias fields
//! at installed faces — no face is added or removed — so every derived
//! view is unaffected (Typst reads face data, never the alias fields).

use std::sync::{Arc, OnceLock};

/// The process-wide system font database, loaded and fixed up once.
/// Cloning the returned `Arc` is cheap — share it, never reload.
pub fn system_db() -> &'static Arc<fontdb::Database> {
    static SYSTEM_DB: OnceLock<Arc<fontdb::Database>> = OnceLock::new();
    SYSTEM_DB.get_or_init(|| {
        let mut db = fontdb::Database::new();
        // resvg's own CLI calls load_system_fonts() — mirror that here so
        // diagram / SVG labels and PDF text actually render.
        db.load_system_fonts();
        // The generic families may point at fonts that are not installed;
        // re-point them at faces that are actually present so <text> is
        // never silently dropped.
        ensure_generic_families_resolve(&mut db);
        Arc::new(db)
    })
}

/// Re-point fontdb's CSS generic families (`sans-serif`, `serif`,
/// `monospace`) at faces that actually exist in `db`.
///
/// fontdb resolves each generic to exactly one family name — `prefer[0]`
/// of the system's fontconfig alias ("Noto Sans" / "Noto Serif" on Ubuntu)
/// or its built-in Windows defaults ("Arial" / "Times New Roman") when no
/// alias is loaded — and `Database::query` matches family names exactly.
/// When that single name is not installed (slim distros, containers, CI
/// runners) usvg silently drops every `<text>` span. Re-pointing the
/// generics keeps text rendering with whatever font the system does have.
///
/// Runs once per process, when [`system_db`] builds the shared database
/// (it is idempotent, so a second run would be a no-op).
fn ensure_generic_families_resolve(db: &mut fontdb::Database) {
    use fontdb::{Family, Query, Stretch, Style, Weight};

    fn resolves(db: &fontdb::Database, family: Family<'_>) -> bool {
        db.query(&Query {
            families: std::slice::from_ref(&family),
            weight: Weight::NORMAL,
            stretch: Stretch::Normal,
            style: Style::Normal,
        })
        .is_some()
    }

    // Family names of loaded faces, in load order. Emoji-only faces are
    // skipped: they "resolve" but cannot render ordinary text.
    let mut families: Vec<String> = Vec::new();
    for face in db.faces() {
        for (name, _) in &face.families {
            if name.to_ascii_lowercase().contains("emoji") {
                continue;
            }
            if !families.contains(name) {
                families.push(name.clone());
            }
        }
    }
    if families.is_empty() {
        return;
    }

    let pick = |hint: &str| -> Option<String> {
        families
            .iter()
            .find(|f| f.to_ascii_lowercase().contains(hint))
            .cloned()
            .or_else(|| families.first().cloned())
    };

    if !resolves(db, Family::SansSerif) {
        if let Some(name) = pick("sans") {
            db.set_sans_serif_family(name);
        }
    }
    if !resolves(db, Family::Serif) {
        if let Some(name) = pick("serif") {
            db.set_serif_family(name);
        }
    }
    if !resolves(db, Family::Monospace) {
        if let Some(name) = pick("mono") {
            db.set_monospace_family(name);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Both font runtimes draw from this one database: the scan runs
    /// once, and every caller sees the same faces.
    #[test]
    fn system_db_is_shared_and_populated() {
        let a = system_db();
        let b = system_db();
        assert!(Arc::ptr_eq(a, b), "two loads produced two databases");
        assert!(
            a.faces().next().is_some(),
            "no system fonts found — this test needs at least one installed font"
        );
    }
}
