# MarkMark Product & Architecture Overview

This document summarizes MarkMark's product positioning, core usage scenarios, behavioral specifications, constraints and non-goals, and corresponding technical architecture.

## 1. Product Positioning & Goals

MarkMark (originally planned under the name MarkNote) is a **notepad-lightweight, minimalist desktop Markdown application** built with Tauri. It delivers a Typora-like single-column, seamless WYSIWYG editing experience with independent multi-window support, always-on-top pinning, and silent auto-save.

- **Target Users**: Primarily the developer for daily personal use, as well as Windows desktop users of MarkMark.
- **Core Value**: Meets three high-frequency desktop workflows in one lightweight tool:
  1. **Instant Document Viewing**: Double-click a local `.md` / `.markdown` file to open it in an independent compact window with full rendering of Mermaid diagrams and Base64-embedded images.
  2. **Always-on-Top Reference**: Pin any window on top of other desktop applications to keep specs, diagrams, and screenshot-rich docs in view side by side.
  3. **Zero-Friction Scratchpad**: Launch directly as a scratchpad, close without confirmation dialogs, and automatically restore previous edits on next launch (Hot-Exit)—with images embedded directly as Base64 inside the single Markdown file without external path dependencies.

## 2. Core Features & Behavioral Specifications

### 2.1 Window & Launch Model

- **Independent Multi-Window**: Each `.md` file or scratchpad runs in its own compact window; there is no single-window multi-tab bar.
- **File Associations & Single-Instance Forwarding**: Opening local `.md` / `.markdown` files via file association or CLI arguments is coordinated by the primary instance to open or focus the corresponding file window.
- **Always-on-Top Pinning**: One-click pinning keeps a compact, distraction-free window floating above IDEs or other applications for side-by-side reference.

### 2.2 Silent Auto-Save & Hot-Exit

- **Zero Close Prompts**: Closing either a scratchpad or an open local `.md` file never shows a "Save changes?" confirmation dialog.
- **Scratchpad Persistence**: Scratchpad contents are automatically persisted in the application data directory and restored on next startup when no file argument is passed.
- **Atomic File Auto-Save**: Edits to an open `.md` file are automatically written back to the source file via atomic writes.

### 2.3 Editing & Rendering Capabilities

- **Single-Column Seamless WYSIWYG**: Powered by Milkdown for a Typora-style live-rendered editing experience, with minimal titlebar controls for toggling source mode and read-only mode.
- **`/` Slash Commands**: Supports a `/` slash menu for quick insertion of common Markdown blocks and elements.
- **Mermaid Diagram Rendering**: Renders Mermaid code blocks inline as diagrams.
- **Base64-Embedded Images**: Renders embedded Base64 images and automatically converts pasted local images into Base64 `data:` URIs embedded directly in the Markdown document (never generating local path references).

### 2.4 In-App Auto-Update & Release Pipeline

- **Silent Startup Check**: Checks for updates silently in the background on startup without blocking launch; no update, offline state, or check failure is ignored silently with no error dialogs.
- **Non-Intrusive Titlebar Indicator**: When a new version is available, only a lightweight update button appears in the minimal titlebar—without pre-downloading installers in the background or showing modal prompts.
- **Click-to-Install with Silent Flush**: Clicking the titlebar update button downloads the installer, verifies its signature, installs it, and restarts the app; before restarting, all open windows are coordinated to flush auto-saved files and scratchpads silently (preserving the zero-prompt Hot-Exit experience).
- **Automated CI/CD Release**: Pushing a semantic version tag (`v*.*.*`) triggers GitHub Actions to validate version consistency and signing keys, run frontend/Rust checks and tests, build signed Windows artifacts and `latest.json`, and publish a GitHub Draft Release.

## 3. Constraints & Non-Goals (Out of Scope)

### Core Constraints

- **Notepad-Scale Minimalism**: Built on Tauri with restrained UI and footprint, fast startup, and compact windows suited for floating always-on-top usage.
- **Self-Contained Images**: Strictly uses Base64-embedded images rather than external local image path references.
- **Windows-Focused Signed Updates**: Update and release automation currently targets Windows using Tauri's official updater signing mechanism (public key in `src-tauri/tauri.conf.json`, private key stored in GitHub Secrets).

### Out of Scope

- No open plugin ecosystem or bloated general-purpose/commercial features.
- No persistent sidebar file tree, knowledge-base management, or single-window multi-tab interface.
- No local image asset folder management or external image hosting/CDN management.
- No confirmation dialogs on save or close.
- Currently out of scope for updates/releases: macOS/Linux multi-platform builds, a dedicated settings page or manual "Check for Updates" menu, background pre-downloading before user click, forced-update modals, and custom mirror/proxy support.

## 4. Architecture Overview

| Layer | Responsibilities | Key Modules |
| --- | --- | --- |
| **Frontend Editor & UI**<br>(TypeScript + Vite + Milkdown + Mermaid) | Single-column WYSIWYG editor, `/` slash menu, Mermaid node rendering, paste-to-Base64 image handling, source/read-only toggles, debounced auto-save, and custom titlebar interactions | [src/main.ts](../src/main.ts), [setup.ts](../src/editor/setup.ts), [slashMenu.ts](../src/editor/slashMenu.ts), [mermaidNode.ts](../src/editor/mermaidNode.ts), [imagePaste.ts](../src/editor/imagePaste.ts), [sourceToggle.ts](../src/editor/sourceToggle.ts), [autoSave.ts](../src/persistence/autoSave.ts), [titlebar.ts](../src/window/titlebar.ts) |
| **Tauri Desktop Host**<br>(Rust / Tauri 2) | Single-instance lock & CLI arg forwarding, multi-window management, atomic file I/O, scratchpad session persistence (Hot-Exit), Base64 image reading, silent updater state machine & pre-update flush coordination | [lib.rs](../src-tauri/src/lib.rs), [commands.rs](../src-tauri/src/commands.rs), [session.rs](../src-tauri/src/session.rs), [single_instance.rs](../src-tauri/src/single_instance.rs), [window_mgr.rs](../src-tauri/src/window_mgr.rs), [updater.rs](../src-tauri/src/updater.rs), [tauri.conf.json](../src-tauri/tauri.conf.json) |
| **Build & Release Pipeline**<br>(GitHub Actions) | Tag/version validation, frontend & Rust test/lint checks, signed Windows bundle & `latest.json` generation, and Draft Release creation | [release.yml](../.github/workflows/release.yml) |
