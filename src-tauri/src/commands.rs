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

#[tauri::command]
pub fn read_markdown_file(path: String) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("file path must not be empty".to_string());
    }
    read_text_or_empty(Path::new(trimmed))
}

#[tauri::command]
pub fn write_markdown_file_atomic(path: String, content: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("file path must not be empty".to_string());
    }
    write_text_atomic(Path::new(trimmed), &content)
}

#[tauri::command]
pub fn open_markdown_window(app: AppHandle, path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("file path must not be empty".to_string());
    }
    window_mgr::open_or_focus_file_window(&app, Path::new(trimmed))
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
}
