use std::path::{Component, Path, PathBuf};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub const DEFAULT_WINDOW_WIDTH: f64 = 860.0;
pub const DEFAULT_WINDOW_HEIGHT: f64 = 680.0;
pub const MIN_WINDOW_WIDTH: f64 = 360.0;
pub const MIN_WINDOW_HEIGHT: f64 = 260.0;

pub fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(unc_tail) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{unc_tail}"));
    }
    if let Some(local_tail) = text.strip_prefix(r"\\?\") {
        return PathBuf::from(local_tail);
    }
    path.to_path_buf()
}

pub fn normalize_file_path(path: &Path) -> PathBuf {
    if let Ok(canonical) = std::fs::canonicalize(path) {
        return strip_windows_verbatim_prefix(&canonical);
    }

    if let (Some(parent), Some(file_name)) = (path.parent(), path.file_name()) {
        if !parent.as_os_str().is_empty() {
            if let Ok(canonical_parent) = std::fs::canonicalize(parent) {
                return strip_windows_verbatim_prefix(&canonical_parent).join(file_name);
            }
        }
    }

    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                normalized.pop();
            }
            other => normalized.push(other.as_os_str()),
        }
    }
    normalized
}

pub fn file_window_label(path: &Path) -> String {
    let normalized = normalize_file_path(path);
    let key = normalized.to_string_lossy();
    #[cfg(windows)]
    let canonical_key = key.to_lowercase();
    #[cfg(not(windows))]
    let canonical_key = key.into_owned();

    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in canonical_key.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("file-{hash:016x}")
}

pub fn encode_query_component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.as_bytes() {
        let is_unreserved =
            byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            encoded.push(*byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

pub fn build_file_window_url(path: &Path) -> String {
    let normalized = normalize_file_path(path);
    let path_str = normalized.to_string_lossy();
    format!(
        "index.html?mode=file&path={}",
        encode_query_component(&path_str)
    )
}

pub fn build_scratchpad_window_url(id: &str) -> String {
    format!(
        "index.html?mode=scratchpad&id={}",
        encode_query_component(id)
    )
}

fn configure_window_builder<'a>(
    app: &'a AppHandle,
    label: String,
    title: String,
    url: String,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()))
        .title(title)
        .inner_size(DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT)
        .min_inner_size(MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT)
        .resizable(true)
        .decorations(false)
}

pub fn open_or_focus_file_window(app: &AppHandle, path: &Path) -> Result<(), String> {
    let normalized = normalize_file_path(path);
    let label = file_window_label(&normalized);

    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        existing
            .set_focus()
            .map_err(|e| format!("failed to focus existing window: {e}"))?;
        return Ok(());
    }

    let file_name = normalized
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled.md");
    let title = crate::format_window_title(Some(file_name));
    let url = build_file_window_url(&normalized);

    configure_window_builder(app, label, title, url)
        .build()
        .map_err(|e| format!("failed to create file window: {e}"))?;

    Ok(())
}

pub fn open_scratchpad_window(app: &AppHandle, id: &str) -> Result<(), String> {
    let label = format!("scratchpad-{id}");
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        existing
            .set_focus()
            .map_err(|e| format!("failed to focus scratchpad window: {e}"))?;
        return Ok(());
    }

    let url = build_scratchpad_window_url(id);
    configure_window_builder(app, label, "Scratchpad - MarkMark".to_string(), url)
        .build()
        .map_err(|e| format!("failed to create scratchpad window: {e}"))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deduplicates_identical_paths_into_same_window_label() {
        let a = Path::new(r"D:\Users\yescc\Desktop\marknote\SPEC.md");
        let b = Path::new(r"d:\users\yescc\desktop\marknote\.\SPEC.md");
        assert_eq!(file_window_label(a), file_window_label(b));

        let other = Path::new(r"D:\Users\yescc\Desktop\marknote\README.md");
        assert_ne!(file_window_label(a), file_window_label(other));
    }

    #[test]
    fn encodes_query_component_safely() {
        let encoded = encode_query_component(r"D:\notes\需求 文档 #1.md");
        assert!(!encoded.contains(' '));
        assert!(!encoded.contains('#'));
        assert!(!encoded.contains('\\'));
        assert!(!encoded.contains(':'));
    }
}
