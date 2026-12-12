use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Mutex;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct WindowState {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub maximized: bool,
}

#[derive(Serialize, Deserialize)]
pub struct FileInfo {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
}

/// Metadata for a single file used for external-modification detection,
/// read-only indication and existence checks, fetched in one round-trip.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FileInfoMeta {
    pub exists: bool,
    pub mtime_ms: u64,
    pub size: u64,
    pub readonly: bool,
}

pub struct OpenedUrls(pub Mutex<Vec<String>>);

/// Command-line arguments that could not be resolved to an existing file,
/// kept apart from `OpenedUrls` so the frontend can report them at startup
/// instead of the app silently ignoring them.
pub struct MissingFiles(pub Mutex<Vec<String>>);

/// What one window currently shows: the title it reported (its active tab's
/// name) and the canonical paths of its open tabs.
#[derive(Clone, Debug, Default, Serialize)]
pub struct WindowInfo {
    pub title: String,
    pub paths: Vec<String>,
}

/// Per-window view of what is open, keyed by window label. Lives in Rust so
/// the OS-open routing (single-instance forwards, macOS `RunEvent::Opened`)
/// can answer "which window already shows this file?" without a frontend
/// round trip. Fed by the `report_tabs` command; entries whose window is
/// gone are ignored (the registry is a hint — `app.webview_windows()` is
/// the truth).
#[derive(Default)]
pub struct WindowRegistry(pub Mutex<BTreeMap<String, WindowInfo>>);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_state_serializes_to_json() {
        let state = WindowState {
            x: 100.0,
            y: 200.0,
            width: 1200.0,
            height: 800.0,
            maximized: false,
        };
        let json = serde_json::to_string(&state).unwrap();
        assert!(json.contains("\"x\":100.0"));
        assert!(json.contains("\"y\":200.0"));
        assert!(json.contains("\"width\":1200.0"));
        assert!(json.contains("\"height\":800.0"));
        assert!(json.contains("\"maximized\":false"));
    }

    #[test]
    fn window_state_deserializes_from_json() {
        let json = r#"{"x":50.0,"y":75.0,"width":1024.0,"height":768.0,"maximized":true}"#;
        let state: WindowState = serde_json::from_str(json).unwrap();
        assert_eq!(state.x, 50.0);
        assert_eq!(state.y, 75.0);
        assert_eq!(state.width, 1024.0);
        assert_eq!(state.height, 768.0);
        assert!(state.maximized);
    }

    #[test]
    fn window_state_round_trip() {
        let original = WindowState {
            x: -10.5,
            y: 30.25,
            width: 800.0,
            height: 600.0,
            maximized: true,
        };
        let json = serde_json::to_string(&original).unwrap();
        let restored: WindowState = serde_json::from_str(&json).unwrap();
        assert_eq!(original.x, restored.x);
        assert_eq!(original.y, restored.y);
        assert_eq!(original.width, restored.width);
        assert_eq!(original.height, restored.height);
        assert_eq!(original.maximized, restored.maximized);
    }

    #[test]
    fn file_info_serializes_to_json() {
        let info = FileInfo {
            path: "/home/user/test.md".to_string(),
            name: "test.md".to_string(),
            is_dir: false,
            size: 1024,
        };
        let json = serde_json::to_string(&info).unwrap();
        assert!(json.contains("\"path\":\"/home/user/test.md\""));
        assert!(json.contains("\"name\":\"test.md\""));
        assert!(json.contains("\"is_dir\":false"));
        assert!(json.contains("\"size\":1024"));
    }

    #[test]
    fn file_info_deserializes_from_json() {
        let json = r#"{"path":"/tmp","name":"tmp","is_dir":true,"size":0}"#;
        let info: FileInfo = serde_json::from_str(json).unwrap();
        assert_eq!(info.path, "/tmp");
        assert_eq!(info.name, "tmp");
        assert!(info.is_dir);
        assert_eq!(info.size, 0);
    }

    #[test]
    fn file_info_round_trip() {
        let original = FileInfo {
            path: "/home/user/doc.md".to_string(),
            name: "doc.md".to_string(),
            is_dir: false,
            size: 512,
        };
        let json = serde_json::to_string(&original).unwrap();
        let restored: FileInfo = serde_json::from_str(&json).unwrap();
        assert_eq!(original.path, restored.path);
        assert_eq!(original.name, restored.name);
        assert_eq!(original.is_dir, restored.is_dir);
        assert_eq!(original.size, restored.size);
    }

    #[test]
    fn file_info_meta_round_trip() {
        let original = FileInfoMeta {
            exists: true,
            mtime_ms: 1_700_000_000_000,
            size: 4096,
            readonly: false,
        };
        let json = serde_json::to_string(&original).unwrap();
        let restored: FileInfoMeta = serde_json::from_str(&json).unwrap();
        assert_eq!(original.exists, restored.exists);
        assert_eq!(original.mtime_ms, restored.mtime_ms);
        assert_eq!(original.size, restored.size);
        assert_eq!(original.readonly, restored.readonly);
    }

    #[test]
    fn opened_urls_returns_and_clears() {
        let urls = OpenedUrls(Mutex::new(vec![
            "/path/to/a.md".to_string(),
            "/path/to/b.md".to_string(),
        ]));
        let result = urls.0.lock().unwrap().drain(..).collect::<Vec<_>>();
        assert_eq!(result, vec!["/path/to/a.md", "/path/to/b.md"]);
        assert!(urls.0.lock().unwrap().is_empty());
    }

    #[test]
    fn opened_urls_returns_empty_when_none() {
        let urls = OpenedUrls(Mutex::new(vec![]));
        let result = urls.0.lock().unwrap().drain(..).collect::<Vec<_>>();
        assert!(result.is_empty());
    }
}
