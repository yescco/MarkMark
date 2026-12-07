use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

pub const UPDATE_STATUS_EVENT: &str = "markmark://update-status";
pub const FLUSH_BEFORE_UPDATE_EVENT: &str = "markmark://flush-before-update";

const FLUSH_TIMEOUT: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum UpdatePhase {
    #[default]
    Idle,
    Available,
    Downloading,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatusPayload {
    pub status: UpdatePhase,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FlushRequestPayload {
    pub request_id: u64,
}

#[derive(Default)]
struct UpdateMachine {
    phase: UpdatePhase,
    version: Option<String>,
    pending_update: Option<Update>,
}

impl UpdateMachine {
    fn status_payload(&self) -> UpdateStatusPayload {
        UpdateStatusPayload {
            status: self.phase,
            version: self.version.clone(),
        }
    }

    fn set_available(&mut self, version: String, update: Option<Update>) {
        self.phase = UpdatePhase::Available;
        self.version = Some(version);
        self.pending_update = update;
    }

    fn begin_download(&mut self) -> Option<(Option<Update>, UpdateStatusPayload)> {
        if self.phase != UpdatePhase::Available {
            return None;
        }
        self.phase = UpdatePhase::Downloading;
        Some((self.pending_update.clone(), self.status_payload()))
    }

    fn revert_to_available(&mut self) -> Option<UpdateStatusPayload> {
        if self.phase != UpdatePhase::Downloading {
            return None;
        }
        if self.version.is_some() {
            self.phase = UpdatePhase::Available;
            Some(self.status_payload())
        } else {
            self.phase = UpdatePhase::Idle;
            None
        }
    }
}

#[derive(Debug, Default)]
struct FlushState {
    next_request_id: u64,
    active_request_id: Option<u64>,
    pending_windows: HashSet<String>,
}

#[derive(Debug, Default)]
pub struct FlushCoordinator {
    inner: Mutex<FlushState>,
    cvar: Condvar,
}

impl FlushCoordinator {
    pub fn begin(&self, windows: HashSet<String>) -> Option<u64> {
        if windows.is_empty() {
            return None;
        }
        let mut guard = self.inner.lock().ok()?;
        guard.next_request_id = guard.next_request_id.wrapping_add(1).max(1);
        let request_id = guard.next_request_id;
        guard.active_request_id = Some(request_id);
        guard.pending_windows = windows;
        Some(request_id)
    }

    pub fn ack(&self, request_id: u64, window_label: &str) -> bool {
        let Ok(mut guard) = self.inner.lock() else {
            return false;
        };
        if guard.active_request_id != Some(request_id) {
            return false;
        }
        let removed = guard.pending_windows.remove(window_label);
        if guard.pending_windows.is_empty() {
            self.cvar.notify_all();
        }
        removed
    }

    pub fn wait_until_flushed(&self, request_id: u64, timeout: Duration) -> bool {
        let Ok(mut guard) = self.inner.lock() else {
            return false;
        };
        let deadline = Instant::now() + timeout;
        while guard.active_request_id == Some(request_id) && !guard.pending_windows.is_empty() {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                break;
            }
            let Ok((next_guard, wait_res)) = self.cvar.wait_timeout(guard, remaining) else {
                return false;
            };
            guard = next_guard;
            if wait_res.timed_out() {
                break;
            }
        }
        let complete =
            guard.active_request_id == Some(request_id) && guard.pending_windows.is_empty();
        if guard.active_request_id == Some(request_id) {
            guard.active_request_id = None;
            guard.pending_windows.clear();
        }
        complete
    }
}

pub struct UpdaterManager {
    machine: Mutex<UpdateMachine>,
    startup_checked: AtomicBool,
    flush: Arc<FlushCoordinator>,
}

impl Default for UpdaterManager {
    fn default() -> Self {
        Self::new()
    }
}

impl UpdaterManager {
    pub fn new() -> Self {
        Self {
            machine: Mutex::new(UpdateMachine::default()),
            startup_checked: AtomicBool::new(false),
            flush: Arc::new(FlushCoordinator::default()),
        }
    }

    pub fn status_payload(&self) -> UpdateStatusPayload {
        self.machine
            .lock()
            .map(|guard| guard.status_payload())
            .unwrap_or(UpdateStatusPayload {
                status: UpdatePhase::Idle,
                version: None,
            })
    }

    fn mark_available(&self, update: Update) -> UpdateStatusPayload {
        let version = update.version.clone();
        if let Ok(mut guard) = self.machine.lock() {
            guard.set_available(version, Some(update));
            return guard.status_payload();
        }
        UpdateStatusPayload {
            status: UpdatePhase::Idle,
            version: None,
        }
    }

    fn begin_download(&self) -> Option<(Update, UpdateStatusPayload)> {
        let mut guard = self.machine.lock().ok()?;
        let (maybe_update, payload) = guard.begin_download()?;
        match maybe_update {
            Some(update) => Some((update, payload)),
            None => {
                guard.revert_to_available();
                None
            }
        }
    }

    fn revert_after_failure(&self) -> Option<UpdateStatusPayload> {
        let mut guard = self.machine.lock().ok()?;
        guard.revert_to_available()
    }
}

fn emit_status(app: &AppHandle, payload: &UpdateStatusPayload) {
    let _ = app.emit(UPDATE_STATUS_EVENT, payload);
}

pub fn spawn_startup_check(app: AppHandle) {
    let manager = app.state::<UpdaterManager>();
    if manager.startup_checked.swap(true, Ordering::SeqCst) {
        return;
    }

    tauri::async_runtime::spawn(async move {
        let Ok(updater) = app.updater() else {
            return;
        };
        let Ok(Some(update)) = updater.check().await else {
            return;
        };

        let payload = app.state::<UpdaterManager>().mark_available(update);
        emit_status(&app, &payload);
    });
}

#[tauri::command]
pub fn get_update_status(state: State<'_, UpdaterManager>) -> UpdateStatusPayload {
    state.status_payload()
}

#[tauri::command]
pub fn ack_update_flush(
    state: State<'_, UpdaterManager>,
    request_id: u64,
    window_label: String,
) -> bool {
    state.flush.ack(request_id, &window_label)
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    let Some((update, downloading_payload)) = app.state::<UpdaterManager>().begin_download() else {
        return Ok(());
    };
    emit_status(&app, &downloading_payload);

    let bytes = match update.download(|_, _| {}, || {}).await {
        Ok(bytes) => bytes,
        Err(err) => {
            eprintln!("update download failed: {err}");
            if let Some(payload) = app.state::<UpdaterManager>().revert_after_failure() {
                emit_status(&app, &payload);
            }
            return Err(format!("failed to download update: {err}"));
        }
    };

    let open_windows: HashSet<String> = app.webview_windows().keys().cloned().collect();
    let flush = Arc::clone(&app.state::<UpdaterManager>().flush);
    if let Some(request_id) = flush.begin(open_windows) {
        let _ = app.emit(
            FLUSH_BEFORE_UPDATE_EVENT,
            FlushRequestPayload { request_id },
        );
        let _ = tauri::async_runtime::spawn_blocking(move || {
            flush.wait_until_flushed(request_id, FLUSH_TIMEOUT);
        })
        .await;
    }

    if let Err(err) = update.install(&bytes) {
        eprintln!("update install failed: {err}");
        if let Some(payload) = app.state::<UpdaterManager>().revert_after_failure() {
            emit_status(&app, &payload);
        }
        return Err(format!("failed to install update: {err}"));
    }

    #[cfg(not(windows))]
    app.restart();

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_update_status_payload_in_camel_case() {
        let idle = UpdateStatusPayload {
            status: UpdatePhase::Idle,
            version: None,
        };
        let available = UpdateStatusPayload {
            status: UpdatePhase::Available,
            version: Some("0.1.2".to_string()),
        };

        assert_eq!(
            serde_json::to_value(idle).unwrap(),
            serde_json::json!({ "status": "idle", "version": null })
        );
        assert_eq!(
            serde_json::to_value(available).unwrap(),
            serde_json::json!({ "status": "available", "version": "0.1.2" })
        );
    }

    #[test]
    fn update_machine_prevents_duplicate_download_and_reverts_on_failure() {
        let mut machine = UpdateMachine::default();
        assert_eq!(machine.status_payload().status, UpdatePhase::Idle);
        assert!(machine.begin_download().is_none());

        machine.set_available("0.2.0".to_string(), None);
        assert_eq!(
            machine.status_payload(),
            UpdateStatusPayload {
                status: UpdatePhase::Available,
                version: Some("0.2.0".to_string()),
            }
        );

        let (_, downloading) = machine.begin_download().expect("should enter downloading");
        assert_eq!(downloading.status, UpdatePhase::Downloading);
        assert!(machine.begin_download().is_none());

        let reverted = machine.revert_to_available().expect("should revert");
        assert_eq!(reverted.status, UpdatePhase::Available);
        assert_eq!(reverted.version.as_deref(), Some("0.2.0"));
    }

    #[test]
    fn flush_coordinator_completes_once_all_windows_ack() {
        let coordinator = FlushCoordinator::default();
        let windows = HashSet::from(["scratchpad-1".to_string(), "file-abc".to_string()]);
        let req_id = coordinator.begin(windows).expect("non-empty windows");

        assert!(!coordinator.ack(req_id + 1, "scratchpad-1"));
        assert!(coordinator.ack(req_id, "scratchpad-1"));
        assert!(coordinator.ack(req_id, "file-abc"));
        assert!(coordinator.wait_until_flushed(req_id, Duration::from_millis(50)));
    }

    #[test]
    fn flush_coordinator_times_out_if_window_never_acks() {
        let coordinator = FlushCoordinator::default();
        let windows = HashSet::from(["scratchpad-1".to_string()]);
        let req_id = coordinator.begin(windows).expect("non-empty windows");

        assert!(!coordinator.wait_until_flushed(req_id, Duration::from_millis(15)));
        assert!(!coordinator.ack(req_id, "scratchpad-1"));
    }
}
