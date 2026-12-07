use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager, State};

use crate::session::SessionManager;
use crate::window_mgr;

pub fn write_text_atomic(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("failed to create parent directory: {e}"))?;
        }
    }

    let tmp_path = sibling_temp_path(path);
    let write_result = (|| -> Result<(), String> {
        let mut file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp_path)
            .map_err(|e| format!("failed to open temp file {}: {e}", tmp_path.display()))?;

        file.write_all(content.as_bytes())
            .map_err(|e| format!("failed to write temp file: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("failed to sync temp file: {e}"))?;
        drop(file);

        fs::rename(&tmp_path, path)
            .map_err(|e| format!("failed to replace target file {}: {e}", path.display()))?;
        Ok(())
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }

    write_result
}

pub fn read_text_or_empty(path: &Path) -> Result<String, String> {
    match fs::read_to_string(path) {
        Ok(content) => Ok(content),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(String::new()),
        Err(err) => Err(format!("failed to read {}: {err}", path.display())),
    }
}

fn sibling_temp_path(path: &Path) -> PathBuf {
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("note.md");
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    path.with_file_name(format!(".{file_name}.{pid}.{nanos}.marknote.tmp"))
}

fn require_non_empty_path<'a>(path: &'a str, label: &str) -> Result<&'a Path, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(format!("{label} path must not be empty"));
    }
    Ok(Path::new(trimmed))
}

#[tauri::command]
pub fn read_markdown_file(path: String) -> Result<String, String> {
    read_text_or_empty(require_non_empty_path(&path, "file")?)
}

#[tauri::command]
pub fn write_markdown_file_atomic(path: String, content: String) -> Result<(), String> {
    write_text_atomic(require_non_empty_path(&path, "file")?, &content)
}

#[tauri::command]
pub fn open_markdown_window(app: AppHandle, path: String) -> Result<(), String> {
    window_mgr::open_or_focus_file_window(&app, require_non_empty_path(&path, "file")?)
}

#[tauri::command]
pub fn read_scratchpad(state: State<'_, SessionManager>, id: String) -> Result<String, String> {
    state.read_scratchpad(&id)
}

#[tauri::command]
pub fn write_scratchpad(
    state: State<'_, SessionManager>,
    id: String,
    content: String,
) -> Result<(), String> {
    state.write_scratchpad(&id, &content)
}

#[tauri::command]
pub fn create_scratchpad_window(
    app: AppHandle,
    state: State<'_, SessionManager>,
) -> Result<(), String> {
    let id = state.create_scratchpad()?;
    window_mgr::open_scratchpad_window(&app, &id)
}

pub fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0];
        let b1 = if chunk.len() > 1 { chunk[1] } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] } else { 0 };

        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn infer_image_mime(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;

pub fn read_image_file_as_data_url(path: &Path) -> Result<String, String> {
    let mime = infer_image_mime(path).ok_or_else(|| {
        format!(
            "unsupported image extension for {}: expected png, jpg, jpeg, gif, webp, or svg",
            path.display()
        )
    })?;
    let meta = fs::metadata(path)
        .map_err(|e| format!("failed to inspect image {}: {e}", path.display()))?;
    if meta.len() > MAX_IMAGE_BYTES {
        return Err(format!(
            "image {} exceeds 25 MB limit ({} bytes)",
            path.display(),
            meta.len()
        ));
    }
    let bytes =
        fs::read(path).map_err(|e| format!("failed to read image {}: {e}", path.display()))?;
    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

#[tauri::command]
pub fn read_image_as_base64(path: String) -> Result<String, String> {
    read_image_file_as_data_url(require_non_empty_path(&path, "image")?)
}

#[tauri::command]
pub fn prepare_scratchpad_close(
    app: AppHandle,
    state: State<'_, SessionManager>,
    id: String,
) -> Result<(), String> {
    let total_open_windows = app.webview_windows().len();
    state.handle_scratchpad_closing(&id, total_open_windows)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("marknote_cmd_test_{name}_{nanos}"))
    }

    #[test]
    fn read_missing_file_returns_empty_string() {
        let dir = test_temp_dir("missing");
        let missing = dir.join("not-created-yet.md");
        let content = read_text_or_empty(&missing).expect("missing file should return Ok");
        assert!(content.is_empty());
    }

    #[test]
    fn atomic_write_creates_and_replaces_content_without_leftover_tmp() {
        let dir = test_temp_dir("atomic");
        let target = dir.join("nested").join("spec.md");

        write_text_atomic(&target, "# First\n").expect("initial atomic write");
        assert_eq!(read_text_or_empty(&target).unwrap(), "# First\n");

        write_text_atomic(&target, "# Second\n\nBody").expect("overwrite atomic write");
        assert_eq!(read_text_or_empty(&target).unwrap(), "# Second\n\nBody");

        let leftovers: Vec<_> = fs::read_dir(target.parent().unwrap())
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .contains(".marknote.tmp")
            })
            .collect();
        assert!(leftovers.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn encodes_base64_and_reads_supported_image_as_data_url() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");

        let dir = test_temp_dir("image_b64");
        fs::create_dir_all(&dir).unwrap();
        let png_path = dir.join("pixel.PNG");
        fs::write(&png_path, [137_u8, 80, 78, 71]).unwrap();

        let data_url = read_image_file_as_data_url(&png_path).expect("valid png should encode");
        assert_eq!(data_url, "data:image/png;base64,iVBORw==");

        let txt_path = dir.join("note.txt");
        fs::write(&txt_path, b"hello").unwrap();
        assert!(read_image_file_as_data_url(&txt_path).is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
