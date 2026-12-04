//! The paths of files dragged onto the window (`getPathForFile` of the bridge). The page keeps handling drops itself
//! (the shell's own drop handler is off, it would take the drop from the page), so the shell reads the paths from the
//! system's drag pasteboard, which holds the dragged files from the start of a drag until the next one. The bridge asks
//! for them when a drag of files enters the page and matches a `File` by its name and size.
//!
//! macOS only: WebView2 and WebKitGTK give the shell no such pasteboard, and there the bridge answers '' as Electron did
//! for a file that has no path.

use serde::Serialize;
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DroppedFile {
    pub name: String,
    pub size: u64,
    pub path: String,
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
/// The files of these paths that exist, with their names and sizes; folders and missing paths are skipped.
pub fn describe(paths: impl IntoIterator<Item = PathBuf>) -> Vec<DroppedFile> {
    paths
        .into_iter()
        .filter_map(|path| {
            let meta = std::fs::metadata(&path).ok().filter(|m| m.is_file())?;
            let name = path.file_name()?.to_string_lossy().into_owned();
            Some(DroppedFile { name, size: meta.len(), path: path.to_string_lossy().into_owned() })
        })
        .collect()
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
/// `file:///Users/me/a%20b.txt` → `/Users/me/a b.txt`.
pub fn path_of_file_url(raw: &str) -> Option<PathBuf> {
    let url = url::Url::parse(raw).ok()?;
    (url.scheme() == "file").then(|| url.to_file_path().ok()).flatten()
}

#[cfg(target_os = "macos")]
pub fn dragged() -> Vec<DroppedFile> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardNameDrag, NSPasteboardTypeFileURL};
    // SAFETY: the statics are AppKit's constant strings.
    let (name, file_url) = unsafe { (NSPasteboardNameDrag, NSPasteboardTypeFileURL) };
    let board = NSPasteboard::pasteboardWithName(name);
    let Some(items) = board.pasteboardItems() else { return Vec::new() };
    let paths = items.iter().filter_map(|item| item.stringForType(file_url)).filter_map(|s| path_of_file_url(&s.to_string()));
    describe(paths)
}

#[cfg(not(target_os = "macos"))]
pub fn dragged() -> Vec<DroppedFile> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_urls_become_paths() {
        assert_eq!(path_of_file_url("file:///tmp/a%20b.txt"), Some(PathBuf::from("/tmp/a b.txt")));
        assert_eq!(path_of_file_url("https://example.com/a.txt"), None);
        assert_eq!(path_of_file_url("not a url"), None);
    }

    #[test]
    fn describes_files_and_skips_folders_and_missing_paths() {
        let dir = std::env::temp_dir().join(format!("hl-dropped-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("note.md");
        std::fs::write(&file, b"hello").unwrap();
        let got = describe([file.clone(), dir.clone(), dir.join("missing.txt")]);
        assert_eq!(got, vec![DroppedFile { name: "note.md".into(), size: 5, path: file.to_string_lossy().into_owned() }]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
