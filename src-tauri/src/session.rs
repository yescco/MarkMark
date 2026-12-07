use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::commands;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct SessionData {
    pub open_scratchpads: Vec<String>,
}

pub struct SessionManager {
    state_dir: PathBuf,
    inner: Mutex<SessionState>,
}

struct SessionState {
    data: SessionData,
    next_seq: u64,
}

impl SessionManager {
    pub fn load(state_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(state_dir.join("scratchpads"))
            .map_err(|e| format!("failed to create scratchpads dir: {e}"))?;

        let session_path = state_dir.join("session.json");
        let data = match fs::read_to_string(&session_path) {
            Ok(raw) => serde_json::from_str::<SessionData>(&raw).unwrap_or_default(),
            Err(_) => SessionData::default(),
        };

        Ok(Self {
            state_dir,
            inner: Mutex::new(SessionState { data, next_seq: 1 }),
        })
    }

    pub fn scratchpad_file_path(&self, id: &str) -> Result<PathBuf, String> {
        let sanitized = sanitize_scratchpad_id(id)?;
        Ok(self
            .state_dir
            .join("scratchpads")
            .join(format!("{sanitized}.md")))
    }

    pub fn read_scratchpad(&self, id: &str) -> Result<String, String> {
        let path = self.scratchpad_file_path(id)?;
        commands::read_text_or_empty(&path)
    }

    pub fn write_scratchpad(&self, id: &str, content: &str) -> Result<(), String> {
        let path = self.scratchpad_file_path(id)?;
        commands::write_text_atomic(&path, content)
    }

    pub fn ensure_startup_scratchpads(&self) -> Result<Vec<String>, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "session lock poisoned".to_string())?;
        if guard.data.open_scratchpads.is_empty() {
            let id = generate_scratchpad_id(guard.next_seq);
            guard.next_seq += 1;
            guard.data.open_scratchpads.push(id);
            self.persist_locked(&guard.data)?;
        }
        Ok(guard.data.open_scratchpads.clone())
    }

    pub fn create_scratchpad(&self) -> Result<String, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "session lock poisoned".to_string())?;
        let mut id = generate_scratchpad_id(guard.next_seq);
        guard.next_seq += 1;
        while guard.data.open_scratchpads.contains(&id) {
            id = generate_scratchpad_id(guard.next_seq);
            guard.next_seq += 1;
        }
        guard.data.open_scratchpads.push(id.clone());
        self.persist_locked(&guard.data)?;
        Ok(id)
    }

    pub fn handle_scratchpad_closing(
        &self,
        id: &str,
        total_open_windows: usize,
    ) -> Result<(), String> {
        if total_open_windows <= 1 {
            return Ok(());
        }

        let sanitized = sanitize_scratchpad_id(id)?;
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "session lock poisoned".to_string())?;
        let before = guard.data.open_scratchpads.len();
        guard
            .data
            .open_scratchpads
            .retain(|item| item != &sanitized);
        if guard.data.open_scratchpads.len() != before {
            self.persist_locked(&guard.data)?;
        }
        let path = self
            .state_dir
            .join("scratchpads")
            .join(format!("{sanitized}.md"));
        let _ = fs::remove_file(path);
        Ok(())
    }

    fn persist_locked(&self, data: &SessionData) -> Result<(), String> {
        let json = serde_json::to_string_pretty(data)
            .map_err(|e| format!("failed to serialize session.json: {e}"))?;
        let session_path = self.state_dir.join("session.json");
        commands::write_text_atomic(&session_path, &json)
    }
}

pub fn sanitize_scratchpad_id(id: &str) -> Result<String, String> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || !trimmed
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err("invalid scratchpad id".to_string());
    }
    Ok(trimmed.to_string())
}

fn generate_scratchpad_id(seq: u64) -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("s-{millis}-{seq}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("marknote_session_test_{name}_{nanos}"))
    }

    #[test]
    fn first_launch_creates_one_scratchpad_and_persists_across_reload() {
        let dir = test_temp_dir("first_launch");
        let mgr = SessionManager::load(dir.clone()).expect("load session");
        let initial = mgr.ensure_startup_scratchpads().expect("startup ids");
        assert_eq!(initial.len(), 1);

        mgr.write_scratchpad(&initial[0], "# Quick idea\nRemember milk")
            .expect("write scratchpad");

        let reloaded = SessionManager::load(dir.clone()).expect("reload session");
        let restored = reloaded
            .ensure_startup_scratchpads()
            .expect("restored startup ids");
        assert_eq!(restored, initial);
        assert_eq!(
            reloaded.read_scratchpad(&restored[0]).unwrap(),
            "# Quick idea\nRemember milk"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn closing_non_last_removes_scratchpad_while_closing_last_preserves_all() {
        let dir = test_temp_dir("multi_close");
        let mgr = SessionManager::load(dir.clone()).expect("load session");
        let first = mgr.ensure_startup_scratchpads().unwrap()[0].clone();
        let second = mgr.create_scratchpad().unwrap();

        mgr.write_scratchpad(&first, "Note 1").unwrap();
        mgr.write_scratchpad(&second, "Note 2").unwrap();

        // Closing second while first is still open removes second
        mgr.handle_scratchpad_closing(&second, 2).unwrap();
        assert!(!mgr.scratchpad_file_path(&second).unwrap().exists());

        // Closing the last remaining window preserves it for next launch
        mgr.handle_scratchpad_closing(&first, 1).unwrap();

        let reloaded = SessionManager::load(dir.clone()).unwrap();
        let restored = reloaded.ensure_startup_scratchpads().unwrap();
        assert_eq!(restored, vec![first.clone()]);
        assert_eq!(reloaded.read_scratchpad(&first).unwrap(), "Note 1");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_path_traversal_scratchpad_ids() {
        assert!(sanitize_scratchpad_id("../escape").is_err());
        assert!(sanitize_scratchpad_id("").is_err());
        assert_eq!(sanitize_scratchpad_id("s-123_4").unwrap(), "s-123_4");
    }
}
