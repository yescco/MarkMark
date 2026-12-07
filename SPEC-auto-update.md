# Spec Delta: In-App Auto-Update & GitHub Release Pipeline

Status: implemented  
Base Spec: [SPEC.md](SPEC.md)  
Source Intent: [docs/intent/auto-update.md](docs/intent/auto-update.md)

## Objective

Add minimalist, non-intrusive in-app auto-update support for MarkMark on Windows using Tauri v2's official updater (`tauri-plugin-updater`), paired with a GitHub Actions release workflow that builds, signs, generates `latest.json`, and publishes semantic-version (`x.y.z`) releases to GitHub Releases.

## Current Behavior

- **Packaging & Config** ([src-tauri/tauri.conf.json](src-tauri/tauri.conf.json)): `version` is `"0.1.1"`, `bundle.active` is `true` with `targets: "all"`, and no `plugins.updater` or `bundle.createUpdaterArtifacts` configuration exists.
- **Backend Lifecycle** ([src-tauri/src/lib.rs](src-tauri/src/lib.rs), [src-tauri/src/window_mgr.rs](src-tauri/src/window_mgr.rs)): Launches single-instance multi-window architecture (`file-*` and `scratchpad-*`) with no update check or restart coordination.
- **Titlebar UI** ([src/window/titlebar.ts](src/window/titlebar.ts)): `34px` compact titlebar contains save dot, title, read-only pill, and action buttons (`source`, `pin`, `lock`, `minimize`, `close`), with no update indicator.
- **CI / Release**: No `.github/workflows/` exists in the repository.

## New Behavior

### 1. Single-Flight Silent Startup Check (Rust Backend)

- On primary-instance startup, the Rust backend spawns a non-blocking background task (after window creation so cold launch `< 1s` is never delayed) to check the configured GitHub Releases endpoint (`https://github.com/yescco/MarkMark/releases/latest/download/latest.json`) via `tauri-plugin-updater`.
- Update state is held once in app-level managed state (e.g., `UpdateStatus`: `Idle`, `Available { version }`, `Downloading`, `Error` internal-only) and broadcast to all open windows via Tauri events, plus queryable via an IPC command (`get_update_status`) so windows opened later also reflect the current update state.
- Any network failure, timeout, HTTP error, or missing release fails silently (logged to stderr/console at most; never shows a dialog or toast).

### 2. Minimal Titlebar Update Button (Frontend)

- When an update (`Available { version }`) is present, `titlebar.ts` renders a lightweight, icon-only update button in the titlebar actions area (matching the `34px` compact icon buttons before the window separator, hidden by default when `Idle`).
- Hover tooltip displays the target version (e.g., `Update to v0.1.2`) and current status (`Downloading update...` while in progress).
- Clicking the button invokes the backend install command (`install_update`), switches the icon button to a subtle downloading/busy state, and ignores duplicate clicks across any open window while an install is in progress.

### 3. Click-to-Download, Signature Verification, Flush & Restart

- Only after the user clicks the update button does the backend download the Windows installer from `latest.json`, verify its cryptographic signature against the embedded `pubkey` in `tauri.conf.json`, and run the installer.
- Before restarting the app (`AppHandle::restart()` or equivalent clean exit/relaunch):
  - All open windows flush pending debounced auto-saves (`flushLatestAutoSave`) so `.md` files and scratchpad contents are persisted on disk.
  - **Hot-Exit Preservation**: Unlike manually closing a single scratchpad window (which calls `prepare_scratchpad_close` and removes it from `session.json`), an update-triggered restart **must not** unregister active scratchpad windows from `session.json`, so relaunching into the new version restores all open scratchpads cleanly with zero confirmation dialogs.
- If downloading or verification fails after user click, the state resets back to `Available` (so the user can retry) without blocking editing or showing modal errors.

### 4. GitHub Actions Release Pipeline

- Add `.github/workflows/release.yml` triggered when pushing a semantic version tag matching `v*.*.*` (e.g. `v0.1.2`).
- Runs on `windows-latest`, installs `mise` / Node / pnpm / Rust toolchain, runs quality checks (`pnpm test`, `pnpm check`, `cargo test`), and invokes `tauri-apps/tauri-action` with `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) from GitHub Secrets.
- Creates a **Draft** GitHub Release (`releaseDraft: true`) containing the signed Windows NSIS installer (`.exe` + `.sig`) and generated `latest.json` so the maintainer can review and manually publish it.
- `src-tauri/tauri.conf.json` sets `"createUpdaterArtifacts": true` and configures `plugins.updater` with `"endpoints": ["https://github.com/yescco/MarkMark/releases/latest/download/latest.json"]` and the generated public key.

## Success Criteria

1. **Zero Launch Impact & Silent Failure**: Cold launch time and window responsiveness are unaffected when offline or when GitHub is unreachable; no error dialogs appear.
2. **Semver Update Detection**: When `latest.json` advertises a higher `x.y.z` version than the running `tauri.conf.json` version, all open MarkMark windows display the icon-only titlebar update button; when already on the latest version, the button stays hidden.
3. **No Pre-Download**: No installer binary is downloaded during startup check; download begins only after the user clicks the titlebar update button.
4. **End-to-End Install & Hot-Exit Continuity**: Clicking the update button downloads, verifies signature, installs the update, and restarts into the new version without confirmation dialogs, preserving edited `.md` files and all previously open scratchpads.
5. **Automated GitHub Release**: Pushing a `v*.*.*` tag runs the GitHub Actions workflow on `windows-latest`, passes checks, and creates a Draft GitHub Release containing signed Windows artifacts + valid `latest.json` ready for manual publish.
6. **Existing Quality Gates**: `cargo test --manifest-path src-tauri/Cargo.toml`, `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`, `cargo fmt --manifest-path src-tauri/Cargo.toml --check`, `pnpm test`, and `pnpm check` all pass.

## Boundaries

Inherits all boundaries from [SPEC.md](SPEC.md), with the following deltas:

- **Always**:
  - Keep update state single-flight in Rust so multiple open windows do not issue duplicate update checks or concurrent downloads.
  - Flush all dirty editors before update-triggered restart without clearing active scratchpads from `session.json`.
- **Ask First** (covered by approval of this Delta Spec):
  - Adding `tauri-plugin-updater` crate (`Cargo.toml`) and JS/TS binding if used (`package.json`), plus updating `capabilities/default.json` and `tauri.conf.json`.
  - Adding `.github/workflows/release.yml` CI workflow.
- **Never**:
  - Commit `TAURI_SIGNING_PRIVATE_KEY` or signing passwords into the repository.
  - Pre-download update binaries before explicit user click, force-restart while editing, or block startup on network calls.
  - Add modal dialogs, settings windows, or manual "Check for updates" menus.

## Out of Scope (Deferred)

- **macOS / Linux Builds & Updaters**: Windows-only in this delta; multi-OS CI matrix deferred.
- **Settings UI / Manual Update Menu**: Keeping notepad-minimal chrome.
- **Background Pre-Download or Forced Updates**: Updates remain user-initiated after silent detection.
- **Release Notes / Changelog Modal**: Deferred unless requested later.
- **GitHub Mirror / Custom Proxy Configuration**: Direct GitHub Releases endpoint only.

## Assumptions & Open Questions

### Assumptions
1. Repository endpoint is `https://github.com/yescco/MarkMark` and Releases (or `releases/latest/download/latest.json`) are publicly readable by the desktop client without authentication tokens.
2. Windows target uses the NSIS installer (`-setup.exe`), matching standard Tauri Windows auto-update support.
3. Because the private signing key cannot be invented by an agent, you will run `pnpm tauri signer generate` locally once (or paste the generated public key) and add `TAURI_SIGNING_PRIVATE_KEY` (and password if set) to GitHub Repository Secrets before tagging a release.

### Open Questions
None — all open questions resolved (`v*.*.*` tag trigger, Draft Release for manual publish, icon-only titlebar update button). Ready for approval to proceed to Phase 2 (Plan & Tasks).
