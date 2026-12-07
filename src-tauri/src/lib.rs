pub fn format_window_title(document_name: Option<&str>) -> String {
    match document_name.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => format!("{name} - MarkNote"),
        None => "MarkNote".to_string(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running MarkNote");
}

#[cfg(test)]
mod tests {
    use super::format_window_title;

    #[test]
    fn formats_default_and_document_titles() {
        assert_eq!(format_window_title(None), "MarkNote");
        assert_eq!(format_window_title(Some("  ")), "MarkNote");
        assert_eq!(
            format_window_title(Some("spec.md")),
            "spec.md - MarkNote"
        );
    }
}
