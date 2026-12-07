mod commands;
mod session;
mod single_instance;
mod updater;
mod window_mgr;

use tauri::Manager;

pub fn format_window_title(document_name: Option<&str>) -> String {
    match document_name.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => format!("{name} - MarkMark"),
        None => "MarkMark".to_string(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let cwd = std::env::current_dir().unwrap_or_default();
            let raw_args: Vec<String> = std::env::args_os()
                .map(|s| s.to_string_lossy().into_owned())
                .collect();
            let initial_paths = single_instance::resolve_cli_file_args(raw_args, &cwd);

            let state_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("markmark"));

            let session_manager =
                session::SessionManager::load(state_dir.clone()).map_err(std::io::Error::other)?;
            app.manage(session_manager);
            app.manage(updater::UpdaterManager::new());

            let app_handle = app.handle().clone();
            match single_instance::acquire_or_forward(
                &state_dir,
                &initial_paths,
                move |forwarded_paths| {
                    let handle = app_handle.clone();
                    let _ = app_handle.run_on_main_thread(move || {
                        if forwarded_paths.is_empty() {
                            let session_state = handle.state::<session::SessionManager>();
                            if let Ok(ids) = session_state.ensure_startup_scratchpads() {
                                for id in ids {
                                    let _ = window_mgr::open_scratchpad_window(&handle, &id);
                                }
                            }
                        } else {
                            for path in forwarded_paths {
                                let _ = window_mgr::open_or_focus_file_window(&handle, &path);
                            }
                        }
                    });
                },
            ) {
                Ok(single_instance::InstanceRole::ForwardedToExisting) => {
                    std::process::exit(0);
                }
                Ok(single_instance::InstanceRole::Primary(guard)) => {
                    app.manage(guard);
                }
                Err(err) => {
                    eprintln!("single-instance init warning: {err}");
                }
            }

            if initial_paths.is_empty() {
                let ids = app
                    .state::<session::SessionManager>()
                    .ensure_startup_scratchpads()
                    .map_err(std::io::Error::other)?;
                for id in ids {
                    window_mgr::open_scratchpad_window(app.handle(), &id)?;
                }
            } else {
                for path in initial_paths {
                    window_mgr::open_or_focus_file_window(app.handle(), &path)?;
                }
            }

            updater::spawn_startup_check(app.handle().clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::read_markdown_file,
            commands::write_markdown_file_atomic,
            commands::open_markdown_window,
            commands::read_scratchpad,
            commands::write_scratchpad,
            commands::create_scratchpad_window,
            commands::prepare_scratchpad_close,
            commands::read_image_as_base64,
            updater::get_update_status,
            updater::install_update,
            updater::ack_update_flush
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkMark");
}

#[cfg(test)]
mod tests {
    use super::format_window_title;

    #[test]
    fn formats_default_and_document_titles() {
        assert_eq!(format_window_title(None), "MarkMark");
        assert_eq!(format_window_title(Some("  ")), "MarkMark");
        assert_eq!(format_window_title(Some("spec.md")), "spec.md - MarkMark");
    }
}
