use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub struct InstanceGuard {
    _lock_file: File,
    shutdown: Arc<AtomicBool>,
}

impl Drop for InstanceGuard {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::Relaxed);
    }
}

pub enum InstanceRole {
    Primary(InstanceGuard),
    ForwardedToExisting,
}

pub fn resolve_cli_file_args<I>(raw_args: I, cwd: &Path) -> Vec<PathBuf>
where
    I: IntoIterator<Item = String>,
{
    raw_args
        .into_iter()
        .skip(1)
        .filter(|arg| !arg.trim().is_empty() && !arg.starts_with('-'))
        .map(|arg| {
            let candidate = PathBuf::from(arg);
            if candidate.is_absolute() {
                candidate
            } else {
                cwd.join(candidate)
            }
        })
        .collect()
}

pub fn acquire_or_forward<F>(
    state_dir: &Path,
    forwarded_args: &[PathBuf],
    on_args: F,
) -> Result<InstanceRole, String>
where
    F: Fn(Vec<PathBuf>) + Send + 'static,
{
    fs::create_dir_all(state_dir)
        .map_err(|e| format!("failed to create instance state dir: {e}"))?;

    let lock_path = state_dir.join("instance.lock");
    let inbox_dir = state_dir.join("inbox");

    let lock_file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&lock_path)
        .map_err(|e| format!("failed to open instance lock: {e}"))?;

    match lock_file.try_lock() {
        Ok(()) => {
            fs::create_dir_all(&inbox_dir)
                .map_err(|e| format!("failed to create instance inbox dir: {e}"))?;
            drain_inbox(&inbox_dir, &|_| {});

            let shutdown = Arc::new(AtomicBool::new(false));
            let worker_shutdown = Arc::clone(&shutdown);
            thread::spawn(move || {
                while !worker_shutdown.load(Ordering::Relaxed) {
                    drain_inbox(&inbox_dir, &on_args);
                    thread::sleep(Duration::from_millis(80));
                }
            });

            Ok(InstanceRole::Primary(InstanceGuard {
                _lock_file: lock_file,
                shutdown,
            }))
        }
        Err(TryLockError::WouldBlock) => {
            forward_via_inbox(&inbox_dir, forwarded_args)?;
            Ok(InstanceRole::ForwardedToExisting)
        }
        Err(TryLockError::Error(err)) => Err(format!("failed to lock instance file: {err}")),
    }
}

fn drain_inbox<F>(inbox_dir: &Path, on_args: &F)
where
    F: Fn(Vec<PathBuf>),
{
    let Ok(entries) = fs::read_dir(inbox_dir) else {
        return;
    };

    let mut files: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.extension().and_then(|s| s.to_str()) == Some("json"))
        .collect();
    files.sort();

    for file_path in files {
        if let Ok(raw) = fs::read_to_string(&file_path) {
            let _ = fs::remove_file(&file_path);
            if let Ok(raw_paths) = serde_json::from_str::<Vec<String>>(&raw) {
                on_args(raw_paths.into_iter().map(PathBuf::from).collect());
            }
        }
    }
}

fn forward_via_inbox(inbox_dir: &Path, forwarded_args: &[PathBuf]) -> Result<(), String> {
    fs::create_dir_all(inbox_dir)
        .map_err(|e| format!("failed to create instance inbox dir: {e}"))?;

    let serialized_args: Vec<String> = forwarded_args
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    let json = serde_json::to_string(&serialized_args)
        .map_err(|e| format!("failed to serialize args: {e}"))?;

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let stem = format!("{}-{nanos}", std::process::id());
    let tmp_path = inbox_dir.join(format!("{stem}.tmp"));
    let msg_path = inbox_dir.join(format!("{stem}.json"));

    {
        let mut tmp_file =
            File::create(&tmp_path).map_err(|e| format!("failed to create inbox message: {e}"))?;
        tmp_file
            .write_all(json.as_bytes())
            .map_err(|e| format!("failed to write inbox message: {e}"))?;
        let _ = tmp_file.sync_all();
    }
    fs::rename(&tmp_path, &msg_path)
        .map_err(|e| format!("failed to publish inbox message: {e}"))?;

    for _ in 0..80 {
        if !msg_path.exists() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(25));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn test_temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("marknote_si_test_{name}_{nanos}"))
    }

    #[test]
    fn resolves_relative_paths_and_skips_flags() {
        let cwd = Path::new(r"D:\workspace\notes");
        let resolved = resolve_cli_file_args(
            vec![
                "marknote.exe".to_string(),
                "--inspect".to_string(),
                "spec.md".to_string(),
                r"D:\abs\doc.md".to_string(),
            ],
            cwd,
        );

        assert_eq!(
            resolved,
            vec![cwd.join("spec.md"), PathBuf::from(r"D:\abs\doc.md")]
        );
    }

    #[test]
    fn primary_receives_forwarded_paths_from_secondary() {
        let dir = test_temp_dir("forward");
        let (tx, rx) = mpsc::channel();

        let primary = acquire_or_forward(&dir, &[], move |paths| {
            let _ = tx.send(paths);
        })
        .expect("primary acquisition");

        let guard = match primary {
            InstanceRole::Primary(guard) => guard,
            InstanceRole::ForwardedToExisting => panic!("expected primary instance"),
        };

        let forwarded = vec![PathBuf::from(r"D:\docs\design.md")];
        let secondary = acquire_or_forward(&dir, &forwarded, |_| {}).expect("secondary forward");
        assert!(matches!(secondary, InstanceRole::ForwardedToExisting));

        let received = rx
            .recv_timeout(Duration::from_secs(2))
            .expect("primary should receive forwarded path");
        assert_eq!(received, forwarded);

        drop(guard);
        let _ = fs::remove_dir_all(&dir);
    }
}
