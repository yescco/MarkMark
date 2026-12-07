# Implementation Plan: MarkNote — V1

Source spec: [SPEC.md](../SPEC.md)

## Overview

We will build **MarkNote**, a lightweight Tauri v2 desktop Markdown reader, scratchpad, and pinned-reference editor for Windows. The architecture pairs a lean Rust/Tauri v2 host (managing independent windows, single-instance CLI argument forwarding, atomic file & multi-scratchpad session persistence, and local image Base64 encoding) with a focused TypeScript + Milkdown + Mermaid frontend that keeps cold launch fast and window chrome Notepad-minimal.

## Architecture Decisions

1. **Milkdown (ProseMirror + Remark AST) over raw `contenteditable` or heavy React suites**:
   - Milkdown natively parses and serializes CommonMark/GFM via Remark without introducing React/heavy UI framework overhead, preserving existing Mermaid blocks and `data:image/...;base64,...` links during silent auto-save.
2. **Independent Multi-Window Routing in Rust (`window_mgr.rs`)**:
   - Each window receives its mode (`file` with canonical path, or `scratchpad` with unique `scratchpadId`) via URL query params / init payload (`?mode=file&path=...` or `?mode=scratchpad&id=...`) rather than global shared frontend state.
   - `tauri-plugin-single-instance` forwards `.md` CLI arguments from Windows Explorer double-clicks to the running instance, focusing an existing window if that canonical file path is already open or spawning a new window otherwise.
3. **Atomic Writes & Multi-Scratchpad Session Ledger**:
   - Opened `.md` files and scratchpad files (`%APPDATA%/marknote/scratchpads/<id>.md`) use write-to-temp + rename (or safe fallback) in Rust so sudden app termination never leaves a truncated 0-byte file.
   - `%APPDATA%/marknote/session.json` tracks active unclosed scratchpad IDs. Closing a non-last scratchpad removes its ID from `session.json`; closing the last window / exiting the app preserves all currently open scratchpad IDs so every unclosed scratchpad restores on next launch.
4. **Pure-Rust Base64 Fallback for Dropped/Path Images + Browser `FileReader` for Clipboard Blobs**:
   - Clipboard screenshot blobs encode directly via `FileReader.readAsDataURL` in the browser.
   - Drag-and-dropped local image files (or pasted file paths) resolve through a typed Rust IPC command (`read_image_as_base64`) that validates extension/MIME and returns a `data:image/...;base64,...` URI.
5. **Lightweight Monospace Source View (`Ctrl+/`)**:
   - Instead of bundling a second full code editor (like Monaco or full CodeMirror), the raw Markdown source view uses a clean monospace `<textarea>` synced with Milkdown's Markdown serializer and the same `autoSave` / `readOnly` controller, keeping bundle size and startup latency minimal.

## Dependency Graph

```text
Task 1 (mise + Tauri v2 + Vite/Vitest scaffold)
   │
   ├──▶ Task 2 (Milkdown WYSIWYG GFM core + Typora CSS)
   │       │
   │       ├──▶ Task 3 (Multi-window .md open + silent auto-save)
   │       │       │
   │       │       ├──▶ Task 4 (Multi-scratchpad hot-exit session.json)
   │       │       │
   │       │       └──▶ Task 5 (Compact titlebar, always-on-top pin, read-only lock)
   │       │               │
   │       │               └──▶ Task 6 (Ctrl+/ raw Markdown source toggle)
   │       │
   │       ├──▶ Task 7 (Inline Mermaid NodeView render & edit)
   │       │
   │       ├──▶ Task 8 (Base64 image render & paste/drop conversion)
   │       │
   │       └──▶ Task 9 ('/' slash command floating menu)
   │
   └──▶ Task 10 (Windows .md file association + release build + full smoke check)
           (depends on Tasks 3–9)
```

## Task List

### Phase 1: Foundation & Core File Loop
- [x] **Task 1**: Scaffold `mise.toml`, Vite + TypeScript + Vitest, and Tauri v2 Rust host
- [x] **Task 2**: Implement Typora-style Milkdown GFM editor core and prose styling
- [x] **Task 3**: Implement independent multi-window `.md` opening, path deduplication, and silent auto-save

#### Checkpoint 1: Foundation & `.md` Auto-Save Loop
- [x] `cargo test`, `cargo clippy`, `pnpm test`, and `pnpm check` pass
- [ ] Passing a `.md` path opens an independent window, edits round-trip cleanly, and auto-saves silently on close

### Phase 2: Hot-Exit Scratchpads, Floating Chrome & Source Mode
- [ ] **Task 4**: Implement multi-scratchpad hot-exit session persistence (`session.json` + `Ctrl+N`)
- [ ] **Task 5**: Build compact custom titlebar with Always-On-Top Pin (`Ctrl+Shift+P`) and Read-Only Lock
- [ ] **Task 6**: Implement `Ctrl+/` WYSIWYG ↔ raw Markdown source view toggle

#### Checkpoint 2: Scratchpads & Pinned Window UX
- [ ] All unit tests and checks pass
- [ ] Multi-scratchpad hot-exit restores all unclosed scratchpads; pinned window stays on top; read-only lock blocks edits; `Ctrl+/` toggles losslessly

### Phase 3: Rich Editing & Windows Packaging
- [ ] **Task 7**: Implement inline Mermaid diagram NodeView (SVG render + click-to-edit)
- [ ] **Task 8**: Implement Base64 image rendering and clipboard/drop local image → Base64 embedding
- [ ] **Task 9**: Implement `/` slash command floating menu
- [ ] **Task 10**: Configure Windows `.md` file association, release build (`pnpm tauri build`), and final E2E verification

#### Checkpoint 3: Release Ready
- [ ] Full Rust & frontend test/lint suites pass with zero warnings
- [ ] Release `.exe` / installer builds cleanly and passes all [SPEC.md](../SPEC.md) success criteria

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Milkdown Remark serializer alters Mermaid blocks or large Base64 image URIs on round-trip | High | Write explicit round-trip Vitest tests covering `` ```mermaid `` and `data:image/png;base64,...` before wiring auto-save |
| Large Base64 images slow down typing/serialization in ProseMirror | Medium | Debounce serialization/auto-save (`300–400ms`), avoid re-rendering unchanged image nodes, and flush on blur/close |
| Last-window close race deletes active scratchpad from `session.json` before app exit | High | Check remaining open window count *before* removing a scratchpad from `session.json`, and block close only long enough to flush pending writes (microseconds/milliseconds) with zero UI prompts |
| Tauri v2 capabilities/permissions block custom titlebar drag, `set_always_on_top`, or window creation | Medium | Explicitly configure `src-tauri/capabilities/default.json` permissions in Task 1 & Task 5 and verify via `pnpm tauri dev` |
| `mermaid` bundle size increases cold start time | Low | Lazy-initialize or dynamic-import `mermaid` when a document actually contains a `mermaid` block so plain text/notes start instantly |

## Open Questions

None — all decisions resolved in [SPEC.md](../SPEC.md).
