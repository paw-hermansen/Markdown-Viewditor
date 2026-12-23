use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use tauri::State;

use crate::error::AppError;
use crate::state::{FileInfo, FileInfoMeta, MissingFiles, OpenedUrls};

/// What the app was asked to open at startup: the existing files (canonical
/// paths, deduped) and the arguments that could not be resolved (original
/// spelling, deduped) so the frontend can report those instead of the app
/// silently ignoring them.
#[derive(serde::Serialize)]
pub struct OpenedUrlsReport {
    pub opened: Vec<String>,
    pub missing: Vec<String>,
}

#[tauri::command]
pub fn opened_urls(opened: State<OpenedUrls>, missing: State<MissingFiles>) -> OpenedUrlsReport {
    // Poison-tolerant: a panic on another thread must not make this command
    // panic too and take the app down with it.
    let drain = |m: &std::sync::Mutex<Vec<String>>| -> Vec<String> {
        m.lock()
            .unwrap_or_else(|p| p.into_inner())
            .drain(..)
            .collect()
    };
    OpenedUrlsReport {
        opened: drain(&opened.0),
        missing: drain(&missing.0),
    }
}

/// Canonicalize each path, keeping the original spelling when it cannot be
/// resolved (e.g. the file no longer exists). Tab identity is canonical so a
/// file reached through different spellings only ever opens once.
///
/// `dunce::canonicalize` (not `fs::canonicalize`) so the result never carries
/// the Windows `\\?\` verbatim prefix: verbatim paths leak into resolved
/// relative links and are rejected by OS-shell APIs (`openPath` /
/// `ShellExecute`). Rust file I/O re-applies the prefix internally, so long
/// paths keep working.
#[tauri::command]
pub fn canonicalize_paths(paths: Vec<String>) -> Vec<String> {
    paths
        .into_iter()
        .map(|p| {
            dunce::canonicalize(&p)
                .map(|c| c.to_string_lossy().into_owned())
                .unwrap_or(p)
        })
        .collect()
}

/// Decode raw bytes to a String, handling a UTF-8 BOM and falling back to a
/// lossless Latin-1 (ISO-8859-1) decode when the file is not valid UTF-8 so
/// content is never silently corrupted.
fn decode_bytes(bytes: Vec<u8>) -> String {
    let bytes = match bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        Some(rest) => rest,
        None => &bytes,
    };
    match std::str::from_utf8(bytes) {
        // Normalize Windows-style line endings so the editor, store, and
        // saved-content baseline all agree. CodeMirror already uses \n
        // internally; doing it here avoids redundant full-document replacements
        // and state drift when opening CRLF files.
        Ok(s) => s.replace("\r\n", "\n"),
        // Neither arm can fail, so this is infallible by construction.
        Err(_) => bytes.iter().map(|b| *b as char).collect(),
    }
}

#[tauri::command]
pub async fn read_file(path: String) -> Result<String, AppError> {
    Ok(decode_bytes(fs::read(&path)?))
}

/// Read raw file bytes and return them as a base64-encoded string. Unlike
/// `read_file`, this preserves binary data exactly — used by the HTML export
/// pipeline to inline `localimg://` image srcs as `data:` URIs.
#[tauri::command]
pub async fn read_file_as_base64(path: String) -> Result<String, AppError> {
    use base64::Engine;
    let bytes = fs::read(&path)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

/// Whether the existing file at `p` can be written to by this process.
///
/// `permissions().readonly()` is not the whole story on Unix — it misses ACL
/// and ownership restrictions — so there we also probe by opening the file
/// with write intent. Other platforms have no equivalent probe.
fn is_writable(p: &Path, metadata: &fs::Metadata) -> bool {
    if metadata.permissions().readonly() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::fs::OpenOptions;
        if OpenOptions::new().write(true).open(p).is_err() {
            return false;
        }
    }
    #[cfg(not(unix))]
    {
        let _ = p;
    }
    true
}

/// `EXDEV` on Unix, `ERROR_NOT_SAME_DEVICE` on Windows.
///
/// `rename(2)` refuses to move a file across devices, so the atomic write
/// falls back to copy+delete there. The code is 18 on Unix but 17 on
/// Windows: hardcoding 18 silently disabled the fallback on Windows, where
/// a write across drives failed instead of degrading to a non-atomic one.
#[cfg(unix)]
const CROSS_DEVICE: i32 = 18;
#[cfg(windows)]
const CROSS_DEVICE: i32 = 17;

/// Whether `err` is the "source and destination are on different devices"
/// failure that makes an atomic rename impossible.
fn is_cross_device(err: &std::io::Error) -> bool {
    err.raw_os_error() == Some(CROSS_DEVICE)
}

/// Where a write actually goes when `path` is a symbolic link.
///
/// **Symlink policy: write through the link to its target** — a link is a
/// promise about the content at that name (often several links share one
/// target), and `rename`-ing a regular file over it silently breaks every
/// one of them. Every step of the write (read-only check, backup, temp
/// file, rename) therefore runs against the resolved target. A dangling
/// link resolves to the name it declares (relative against the link's own
/// directory) — writing there keeps the link intact and creates the
/// target.
fn write_target(path: &Path) -> std::path::PathBuf {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return path.to_owned();
    };
    if !meta.file_type().is_symlink() {
        return path.to_owned();
    }
    if let Ok(target) = fs::canonicalize(path) {
        return target;
    }
    // Dangling link: follow the name it declares.
    match fs::read_link(path) {
        Ok(link) if link.is_absolute() => link,
        Ok(link) => path.parent().map(|dir| dir.join(&link)).unwrap_or(link),
        Err(_) => path.to_owned(),
    }
}

/// A fresh temp file next to `p`, opened exclusively (`create_new`) so two
/// processes — or two windows of one — saving the same path can never
/// clobber each other's in-flight write (the old shared `{path}.tmp.{pid}`
/// name collided exactly there). Name: `{file_name}.tmp.{pid}-{nonce}`
/// with the nonce from the clock plus a process-local counter; every
/// collision is retried, never overwritten.
fn create_temp_file(p: &Path) -> Result<(fs::File, std::path::PathBuf), AppError> {
    use std::sync::atomic::{AtomicU64, Ordering};

    static NONCE: AtomicU64 = AtomicU64::new(0);
    let file_name = p
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    for _ in 0..64 {
        let n = NONCE.fetch_add(1, Ordering::Relaxed);
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0);
        let tmp = p.with_file_name(format!(
            "{file_name}.tmp.{}-{stamp:016x}{n:04x}",
            std::process::id()
        ));
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
        {
            Ok(file) => return Ok((file, tmp)),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(AppError::Io(e)),
        }
    }
    Err(AppError::Io(std::io::Error::other(
        "could not create a unique temp file",
    )))
}

/// Write `bytes` to `path` as atomically as the filesystem allows.
///
/// - **Symlinks are written through**, never replaced ([`write_target`]).
/// - **The backup is non-clobbering**: the first `<path>.bak` survives —
///   a backup overwritten by the previous save is no safety net (and two
///   windows saving the same path would eat each other's backups). A
///   missing backup is created while the previous version is still
///   intact, so a failed write never loses data. It sits next to the
///   write target (the file whose content is actually replaced).
/// - **The temp file is unique and exclusive** ([`create_temp_file`]),
///   `sync_all`ed before the `rename` so an interrupted save leaves
///   either the old or the new file, never a truncated one.
///
/// A pre-write read-only check emits a typed `AppError::ReadOnly` so the
/// frontend can route to Save As. Shared by the text and binary write
/// commands, which differ only in how their payload reaches us.
fn write_atomic(path: &str, bytes: &[u8]) -> Result<(), AppError> {
    use std::io::Write as _;

    let p = write_target(Path::new(path));

    if let Ok(metadata) = fs::metadata(&p) {
        if !is_writable(&p, &metadata) {
            return Err(AppError::ReadOnly(path.to_string()));
        }
        // Best-effort, non-clobbering backup next to the target.
        let bak = format!("{}.bak", p.display());
        if !Path::new(&bak).exists() {
            let _ = fs::copy(&p, &bak);
        }
    }

    let (mut file, tmp) = create_temp_file(&p)?;
    let written = file.write_all(bytes).and_then(|()| file.sync_all());
    drop(file);
    if let Err(e) = written {
        let _ = fs::remove_file(&tmp);
        return Err(AppError::Io(e));
    }

    match fs::rename(&tmp, &p) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            if is_cross_device(&e) {
                // Cross-device: fall back to copy+delete (non-atomic) so the
                // write still succeeds on unusual mount layouts.
                fs::write(&p, bytes)?;
                Ok(())
            } else {
                Err(AppError::Io(e))
            }
        }
    }
}

/// Atomically write `content` to `path`, leaving a non-clobbering
/// `<path>.bak` backup (see [`write_atomic`] for the write contract). A
/// pre-write read-only check emits a typed `AppError::ReadOnly` so the
/// frontend can route to Save As.
#[tauri::command]
pub async fn write_file(path: String, content: String) -> Result<(), AppError> {
    write_atomic(&path, content.as_bytes())
}

/// Atomically write binary `content` to `path`, leaving a non-clobbering
/// `<path>.bak` backup. Same contract as `write_file`, for opaque binary
/// data (ODT, EPUB, etc.).
///
/// `content` crosses IPC as a **base64 string** (1.33× — the old JSON
/// number-array payload was ~4× bloat), mirroring `read_file_as_base64`;
/// `writeExportFile` in `src/lib/export/save.ts` is the one caller.
#[tauri::command]
pub async fn write_file_binary(path: String, content: String) -> Result<(), AppError> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(content.as_bytes())
        .map_err(|e| AppError::Encoding(format!("invalid base64 file content: {e}")))?;
    write_atomic(&path, &bytes)
}

/// Directory listing for the frontend (the user-themes picker reads it),
/// sorted by name: `read_dir` order is filesystem-dependent and the
/// picker must not reshuffle on every open.
#[tauri::command]
pub async fn list_files(dir: String) -> Result<Vec<FileInfo>, AppError> {
    let entries = std::fs::read_dir(&dir)?;
    let mut files = Vec::new();

    for entry in entries {
        let entry = entry?;
        let metadata = entry.metadata()?;
        let path = entry.path();
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();

        files.push(FileInfo {
            path: path.to_string_lossy().to_string(),
            name,
            is_dir: metadata.is_dir(),
            size: metadata.len(),
        });
    }

    files.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(files)
}

/// Fetch existence, mtime (ms), size and read-only flag in one call, used by
/// the frontend to detect external modification and to drive the read-only
/// indicator without extra round-trips.
#[tauri::command]
pub async fn get_file_info(path: String) -> Result<FileInfoMeta, AppError> {
    match fs::metadata(&path) {
        Ok(metadata) => {
            let mtime_ms = metadata
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            // The same write probe `write_atomic` uses: permissions().readonly()
            // misses Unix ACL and ownership restrictions.
            let readonly = !is_writable(Path::new(&path), &metadata);
            Ok(FileInfoMeta {
                exists: true,
                mtime_ms,
                size: metadata.len(),
                readonly,
            })
        }
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(FileInfoMeta {
            exists: false,
            mtime_ms: 0,
            size: 0,
            readonly: true,
        }),
        Err(e) => Err(AppError::Io(e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    // --- read_file ---

    #[tokio::test]
    async fn read_file_reads_existing_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("test.md");
        std::fs::write(&file_path, "# Hello").unwrap();

        let result = read_file(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert_eq!(result, "# Hello");
    }

    #[tokio::test]
    async fn read_file_returns_error_for_missing_file() {
        let result = read_file("/nonexistent/path/file.md".to_string()).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn read_file_strips_utf8_bom() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("bom.md");
        std::fs::write(&file_path, b"\xEF\xBB\xBF# No BOM").unwrap();

        let result = read_file(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert_eq!(result, "# No BOM");
    }

    #[tokio::test]
    async fn read_file_normalizes_crlf_to_lf() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("crlf.md");
        std::fs::write(&file_path, b"line1\r\nline2\r\n").unwrap();

        let result = read_file(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert_eq!(result, "line1\nline2\n");
    }

    #[tokio::test]
    async fn read_file_falls_back_to_latin1_for_non_utf8() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("latin1.md");
        // 0xE9 is 'é' in Latin-1, invalid as a UTF-8 continuation here.
        std::fs::write(&file_path, [b'h', b'i', 0xE9]).unwrap();

        let result = read_file(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert_eq!(result, "hi\u{00E9}");
    }

    // --- canonicalize_paths ---

    #[test]
    fn canonicalize_paths_resolves_existing_and_keeps_missing_spelling() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("a.md");
        std::fs::write(&file_path, "a").unwrap();
        let dotted = dir
            .path()
            .join(".")
            .join("a.md")
            .to_string_lossy()
            .into_owned();
        let canonical = dunce::canonicalize(&file_path)
            .unwrap()
            .to_string_lossy()
            .into_owned();

        let result = canonicalize_paths(vec![dotted.clone(), "/nonexistent/nope.md".to_string()]);

        assert_eq!(result, vec![canonical, "/nonexistent/nope.md".to_string()]);
        // The resolved spelling differs from the one handed in.
        assert_ne!(result[0], dotted);
    }

    #[test]
    fn canonicalize_paths_keeps_order_and_handles_empty_input() {
        let dir = tempdir().unwrap();
        let first = dir.path().join("first.md");
        let second = dir.path().join("second.md");
        std::fs::write(&first, "1").unwrap();
        std::fs::write(&second, "2").unwrap();

        let result = canonicalize_paths(vec![
            first.to_string_lossy().into_owned(),
            second.to_string_lossy().into_owned(),
        ]);

        assert_eq!(
            result,
            vec![
                dunce::canonicalize(&first)
                    .unwrap()
                    .to_string_lossy()
                    .into_owned(),
                dunce::canonicalize(&second)
                    .unwrap()
                    .to_string_lossy()
                    .into_owned(),
            ]
        );
        assert!(canonicalize_paths(vec![]).is_empty());
    }

    /// Regression: `fs::canonicalize` returns `\\?\C:\...` verbatim paths on
    /// Windows, which leak into resolved relative links and are rejected by
    /// OS-shell APIs (`openPath` → `ShellExecute`). Results must never carry
    /// the prefix.
    #[cfg(windows)]
    #[test]
    fn canonicalize_paths_never_returns_verbatim_prefix() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("a.md");
        std::fs::write(&file_path, "a").unwrap();

        let result = canonicalize_paths(vec![file_path.to_string_lossy().into_owned()]);

        assert!(!result[0].starts_with(r"\\?\"), "got {}", result[0]);
    }

    // --- write_file ---

    #[tokio::test]
    async fn write_file_creates_file_with_content() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("output.md");

        write_file(
            file_path.to_string_lossy().to_string(),
            "Hello World".to_string(),
        )
        .await
        .unwrap();

        let content = std::fs::read_to_string(&file_path).unwrap();
        assert_eq!(content, "Hello World");
    }

    #[tokio::test]
    async fn write_file_overwrites_existing_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("overwrite.md");
        std::fs::write(&file_path, "old content").unwrap();

        write_file(
            file_path.to_string_lossy().to_string(),
            "new content".to_string(),
        )
        .await
        .unwrap();

        let content = std::fs::read_to_string(&file_path).unwrap();
        assert_eq!(content, "new content");
    }

    #[tokio::test]
    async fn write_file_creates_bak_when_overwriting() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("bak.md");
        std::fs::write(&file_path, "old content").unwrap();

        write_file(
            file_path.to_string_lossy().to_string(),
            "new content".to_string(),
        )
        .await
        .unwrap();

        let bak_path = dir.path().join("bak.md.bak");
        assert!(bak_path.exists());
        assert_eq!(std::fs::read_to_string(&bak_path).unwrap(), "old content");
    }

    #[tokio::test]
    async fn write_file_no_bak_for_new_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("fresh.md");

        write_file(
            file_path.to_string_lossy().to_string(),
            "content".to_string(),
        )
        .await
        .unwrap();

        assert!(!dir.path().join("fresh.md.bak").exists());
    }

    // --- write_atomic hardening (5B.11) ---

    #[tokio::test]
    async fn write_file_never_clobbers_an_existing_backup() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("versioned.md");
        for content in ["v1", "v2", "v3"] {
            write_file(file_path.to_string_lossy().to_string(), content.to_string())
                .await
                .unwrap();
        }
        // The backup is the state before the first tracked save; later
        // saves must not eat it (a `.bak` overwritten by the previous
        // save is no safety net).
        assert_eq!(
            std::fs::read_to_string(dir.path().join("versioned.md.bak")).unwrap(),
            "v1"
        );
        assert_eq!(std::fs::read_to_string(&file_path).unwrap(), "v3");
    }

    #[test]
    fn temp_file_names_are_unique_per_write() {
        let dir = tempdir().unwrap();
        let p = dir.path().join("same.md");
        let mut names = std::collections::BTreeSet::new();
        for _ in 0..8 {
            let (file, tmp) = create_temp_file(&p).unwrap();
            drop(file);
            names.insert(tmp.clone());
            std::fs::remove_file(&tmp).unwrap();
        }
        // The old shared `{path}.tmp.{pid}` name collided across writers.
        assert_eq!(names.len(), 8, "temp names must not collide: {names:?}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn write_file_writes_through_symbolic_links() {
        let dir = tempdir().unwrap();
        let target = dir.path().join("real.md");
        std::fs::write(&target, "old").unwrap();
        let link = dir.path().join("link.md");
        std::os::unix::fs::symlink("real.md", &link).unwrap();

        write_file(link.to_string_lossy().to_string(), "new".to_string())
            .await
            .unwrap();

        // The link survives (written through, never replaced) and the
        // target carries the new content.
        assert!(std::fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "new");
        // The backup sits next to the write target.
        assert_eq!(
            std::fs::read_to_string(dir.path().join("real.md.bak")).unwrap(),
            "old"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn write_file_creates_the_target_of_a_dangling_link() {
        let dir = tempdir().unwrap();
        let link = dir.path().join("dangling.md");
        std::os::unix::fs::symlink("missing.md", &link).unwrap();

        write_file(link.to_string_lossy().to_string(), "born".to_string())
            .await
            .unwrap();

        assert!(std::fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(
            std::fs::read_to_string(dir.path().join("missing.md")).unwrap(),
            "born"
        );
    }

    #[tokio::test]
    async fn write_file_leaves_no_temp_file_on_success() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("temp_check.md");

        write_file(
            file_path.to_string_lossy().to_string(),
            "content".to_string(),
        )
        .await
        .unwrap();

        let leftover: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| {
                e.file_name()
                    .to_string_lossy()
                    .contains(&format!(".tmp.{}", std::process::id()))
            })
            .collect();
        assert!(leftover.is_empty());
    }

    #[tokio::test]
    async fn write_file_returns_error_for_invalid_path() {
        let result = write_file(
            "/nonexistent/dir/file.md".to_string(),
            "content".to_string(),
        )
        .await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn write_file_returns_readonly_error_for_ro_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("ro.md");
        std::fs::write(&file_path, "original").unwrap();
        let mut perms = std::fs::metadata(&file_path).unwrap().permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&file_path, perms).unwrap();

        let result = write_file(file_path.to_string_lossy().to_string(), "new".to_string()).await;
        assert!(matches!(result, Err(AppError::ReadOnly(_))));
        assert_eq!(std::fs::read_to_string(&file_path).unwrap(), "original");
    }

    // --- write_file_binary ---

    /// The payload encoding the frontend's `writeExportFile` sends.
    fn b64(bytes: &[u8]) -> String {
        use base64::Engine as _;
        base64::engine::general_purpose::STANDARD.encode(bytes)
    }

    #[tokio::test]
    async fn write_file_binary_writes_bytes_exactly() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("out.bin");
        // Deliberately not valid UTF-8: preserving this is the whole point of
        // the binary command, and the text one would corrupt it.
        let payload = [0x00, 0xFF, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

        write_file_binary(file_path.to_string_lossy().to_string(), b64(&payload))
            .await
            .unwrap();

        assert_eq!(std::fs::read(&file_path).unwrap(), payload);
    }

    #[tokio::test]
    async fn write_file_binary_rejects_invalid_base64() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("bad.bin");
        let err = write_file_binary(
            file_path.to_string_lossy().to_string(),
            "not base64!".into(),
        )
        .await
        .unwrap_err();
        assert!(err.to_string().contains("invalid base64"), "{err}");
        assert!(
            !file_path.exists(),
            "nothing may be written on a bad payload"
        );
    }

    #[tokio::test]
    async fn write_file_binary_overwrites_existing_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("overwrite.bin");
        std::fs::write(&file_path, [1, 2, 3]).unwrap();

        write_file_binary(file_path.to_string_lossy().to_string(), b64(&[9, 8]))
            .await
            .unwrap();

        assert_eq!(std::fs::read(&file_path).unwrap(), [9, 8]);
    }

    #[tokio::test]
    async fn write_file_binary_creates_bak_when_overwriting() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("bak.bin");
        std::fs::write(&file_path, [1, 2, 3]).unwrap();

        write_file_binary(file_path.to_string_lossy().to_string(), b64(&[9, 8]))
            .await
            .unwrap();

        let bak_path = dir.path().join("bak.bin.bak");
        assert!(bak_path.exists());
        assert_eq!(std::fs::read(&bak_path).unwrap(), [1, 2, 3]);
    }

    #[tokio::test]
    async fn write_file_binary_no_bak_for_new_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("fresh.bin");

        write_file_binary(file_path.to_string_lossy().to_string(), b64(&[1]))
            .await
            .unwrap();

        assert!(!dir.path().join("fresh.bin.bak").exists());
    }

    #[tokio::test]
    async fn write_file_binary_leaves_no_temp_file_on_success() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("temp_check.bin");

        write_file_binary(file_path.to_string_lossy().to_string(), b64(&[1]))
            .await
            .unwrap();

        let leftover: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| {
                e.file_name()
                    .to_string_lossy()
                    .contains(&format!(".tmp.{}", std::process::id()))
            })
            .collect();
        assert!(leftover.is_empty());
    }

    #[tokio::test]
    async fn write_file_binary_returns_readonly_error_for_ro_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("ro.bin");
        std::fs::write(&file_path, [1, 2, 3]).unwrap();
        let mut perms = std::fs::metadata(&file_path).unwrap().permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&file_path, perms).unwrap();

        let result = write_file_binary(file_path.to_string_lossy().to_string(), b64(&[9])).await;
        assert!(matches!(result, Err(AppError::ReadOnly(_))));
        assert_eq!(std::fs::read(&file_path).unwrap(), [1, 2, 3]);
    }

    #[tokio::test]
    async fn write_file_binary_returns_error_for_invalid_path() {
        let result = write_file_binary("/nonexistent/dir/file.bin".to_string(), b64(&[1])).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn write_file_binary_matches_write_file_for_the_same_bytes() {
        // The two commands are one implementation; they must stay that way.
        let dir = tempdir().unwrap();
        let text_path = dir.path().join("a.md");
        let bin_path = dir.path().join("b.md");
        let content = "line one\nline two\n";

        write_file(text_path.to_string_lossy().to_string(), content.to_string())
            .await
            .unwrap();
        write_file_binary(
            bin_path.to_string_lossy().to_string(),
            b64(content.as_bytes()),
        )
        .await
        .unwrap();

        assert_eq!(
            std::fs::read(&text_path).unwrap(),
            std::fs::read(&bin_path).unwrap()
        );
    }

    // --- list_files ---

    #[tokio::test]
    async fn list_files_lists_directory_contents() {
        let dir = tempdir().unwrap();
        std::fs::write(dir.path().join("a.md"), "a").unwrap();
        std::fs::write(dir.path().join("b.md"), "b").unwrap();

        let files = list_files(dir.path().to_string_lossy().to_string())
            .await
            .unwrap();
        assert_eq!(files.len(), 2);
        let names: Vec<&str> = files.iter().map(|f| f.name.as_str()).collect();
        assert!(names.contains(&"a.md"));
        assert!(names.contains(&"b.md"));
    }

    #[tokio::test]
    async fn list_files_sorts_entries_by_name() {
        // `read_dir` order is filesystem-dependent; the user-themes picker
        // needs a stable order across opens.
        let dir = tempdir().unwrap();
        for name in ["c.md", "a.md", "b.md"] {
            std::fs::write(dir.path().join(name), name).unwrap();
        }

        let files = list_files(dir.path().to_string_lossy().to_string())
            .await
            .unwrap();
        let names: Vec<&str> = files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, vec!["a.md", "b.md", "c.md"]);
    }

    #[tokio::test]
    async fn list_files_returns_empty_vec_for_empty_dir() {
        let dir = tempdir().unwrap();
        let files = list_files(dir.path().to_string_lossy().to_string())
            .await
            .unwrap();
        assert_eq!(files.len(), 0);
    }

    #[tokio::test]
    async fn list_files_returns_error_for_missing_dir() {
        let result = list_files("/nonexistent/dir".to_string()).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn list_files_marks_directories_correctly() {
        let dir = tempdir().unwrap();
        std::fs::write(dir.path().join("file.txt"), "content").unwrap();
        std::fs::create_dir(dir.path().join("subdir")).unwrap();

        let files = list_files(dir.path().to_string_lossy().to_string())
            .await
            .unwrap();
        let file_entry = files.iter().find(|f| f.name == "file.txt").unwrap();
        let dir_entry = files.iter().find(|f| f.name == "subdir").unwrap();
        assert!(!file_entry.is_dir);
        assert!(dir_entry.is_dir);
    }

    // --- get_file_info ---

    #[tokio::test]
    async fn get_file_info_returns_existing_file_meta() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("info.md");
        std::fs::write(&file_path, "hello world").unwrap();

        let info = get_file_info(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert!(info.exists);
        assert!(!info.readonly);
        assert_eq!(info.size, "hello world".len() as u64);
        assert!(info.mtime_ms > 0);
    }

    #[tokio::test]
    async fn get_file_info_reports_missing_as_not_exists() {
        let info = get_file_info("/nonexistent/file.md".to_string())
            .await
            .unwrap();
        assert!(!info.exists);
    }

    #[tokio::test]
    async fn get_file_info_reports_readonly_flag() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("roinfo.md");
        std::fs::write(&file_path, "x").unwrap();
        let mut perms = std::fs::metadata(&file_path).unwrap().permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&file_path, perms).unwrap();

        let info = get_file_info(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert!(info.exists);
        assert!(info.readonly);
    }

    #[tokio::test]
    async fn get_file_info_detects_size_change() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("size.md");
        std::fs::write(&file_path, "small").unwrap();
        let info1 = get_file_info(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        std::fs::write(&file_path, "much larger content").unwrap();
        let info2 = get_file_info(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert!(info2.size > info1.size);
    }

    #[tokio::test]
    async fn get_file_info_readonly_matches_the_write_probe() {
        // The two must agree or the toolbar read-only indicator and the save
        // path disagree (the ownership/ACL case permissions().readonly()
        // misses is what is_writable's write probe exists for).
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("parity.md");
        std::fs::write(&file_path, "content").unwrap();

        let probe = || {
            let p = Path::new(&file_path);
            is_writable(p, &fs::metadata(p).unwrap())
        };
        let info = get_file_info(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert_eq!(info.readonly, !probe());

        let mut perms = fs::metadata(&file_path).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&file_path, perms).unwrap();
        let info = get_file_info(file_path.to_string_lossy().to_string())
            .await
            .unwrap();
        assert_eq!(info.readonly, !probe());
    }

    // --- cross-device rename fallback ---

    #[test]
    fn cross_device_error_code_matches_the_platform() {
        // The regression this pins: the fallback used to be gated on the
        // literal 18 (Unix `EXDEV`), which silently disabled it on Windows,
        // where the code is 17 (`ERROR_NOT_SAME_DEVICE`) — a write across
        // drives failed there instead of degrading to copy+delete.
        #[cfg(unix)]
        assert_eq!(CROSS_DEVICE, 18, "Unix EXDEV");
        #[cfg(windows)]
        assert_eq!(CROSS_DEVICE, 17, "Windows ERROR_NOT_SAME_DEVICE");
    }

    #[test]
    fn recognizes_the_cross_device_error() {
        let err = std::io::Error::from_raw_os_error(CROSS_DEVICE);
        assert!(is_cross_device(&err));
    }

    #[test]
    fn does_not_treat_other_os_errors_as_cross_device() {
        // `EXISTS` (17) is a real Unix errno — matching it there would
        // misroute an unrelated failure into the non-atomic fallback.
        for code in [1, 2, 13, 17, 30, 28] {
            let err = std::io::Error::from_raw_os_error(code);
            assert_eq!(
                is_cross_device(&err),
                code == CROSS_DEVICE,
                "raw_os_error {code}"
            );
        }
    }

    #[test]
    fn does_not_treat_non_os_errors_as_cross_device() {
        // Errors without an OS code (parse failures, custom errors) can
        // never be a cross-device rename.
        let err = std::io::Error::other("synthetic");
        assert!(!is_cross_device(&err));
    }
}
