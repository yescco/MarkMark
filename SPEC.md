# Spec: MarkNote — V1

Source Intent: [docs/intent/marknote.md](docs/intent/marknote.md)

## Objective

Build **MarkNote**, a minimalist, Notepad-sized Markdown desktop application using **Tauri v2** for personal daily use on Windows. It combines:

1. **Instant `.md` Reader & Editor**: Double-clicking a `.md` file opens it in a clean, single-pane Typora-style WYSIWYG window supporting GFM, `/` slash commands, `Ctrl+/` raw Markdown source toggle, Mermaid diagrams, and embedded Base64 images.
2. **Always-On-Top Floating Reference / Sticky Mode**: Any window can be pinned on top of other windows (`alwaysOnTop`) with compact chrome and a lightweight read-only lock toggle, primarily for keeping `.md` requirement documents (with Mermaid diagrams and Base64 screenshots) visible without accidental edits.
3. **Zero-Friction Multi-Scratchpad Hot-Exit & Auto-Save**: Launching the app directly restores all unclosed scratchpad windows (or opens a fresh scratchpad if none exist) and closes without confirmation dialogs. Editing an opened `.md` file also auto-saves silently to disk with zero save prompts.
4. **Independent Multi-Window Model**: Each `.md` file or scratchpad runs in its own independent compact window (no tab bar, no sidebar file tree).

## Tech Stack

- **Desktop Host**: Tauri v2 (`tauri` 2.x, `tauri-plugin-single-instance` 2.x, Rust `std::fs` commands)
- **Backend Language**: Rust (`rustc 1.100.1`, `cargo 1.100.1` — verified installed)
- **Toolchain Manager**: `mise` (`mise.toml` activating `node = "26.13.1"`, `pnpm = "12.23.0"`)
- **Frontend Build**: Vite 6.x + TypeScript 5.x
- **WYSIWYG Editor Core**: `@milkdown/core`, `@milkdown/preset-commonmark`, `@milkdown/preset-gfm`, `@milkdown/plugin-history`, `@milkdown/plugin-listener`, `@milkdown/plugin-slash` (ProseMirror + Remark AST for faithful Markdown round-tripping)
- **Diagram Rendering**: `mermaid` 11.x (client-side SVG rendering inside custom Milkdown/ProseMirror NodeView for `` ```mermaid `` code blocks)
- **Styling**: Plain CSS / CSS Variables (lightweight custom theme; no heavy UI component library)
- **Target OS**: Windows 10/11 (WebView2)

## Commands

> Run via `mise exec --` (or directly after `mise trust` / shell hook activation via `mise.toml`).

- **Install dependencies**: `mise exec -- pnpm install`
- **Dev (full Tauri app with hot reload)**: `mise exec -- pnpm tauri dev`
- **Build frontend only**: `mise exec -- pnpm build`
- **Build release desktop installer / binary**: `mise exec -- pnpm tauri build`
- **Frontend unit tests**: `mise exec -- pnpm test` (`vitest run`)
- **Frontend typecheck & lint**: `mise exec -- pnpm check` (`tsc --noEmit && eslint src`)
- **Rust unit tests**: `cargo test --manifest-path src-tauri/Cargo.toml`
- **Rust lint & format check**: `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings && cargo fmt --manifest-path src-tauri/Cargo.toml --check`

## Project Structure

```text
marknote/
├── docs/
│   └── intent/
│       └── marknote.md          # Confirmed statement of intent
├── src/                         # Frontend (TypeScript + Vite)
│   ├── main.ts                  # Window bootstrap, Tauri window params & IPC bindings
│   ├── editor/
│   │   ├── setup.ts             # Milkdown editor initialization & Markdown round-trip
│   │   ├── slashMenu.ts         # '/' slash command menu & block insertion actions
│   │   ├── mermaidNode.ts       # Custom ProseMirror NodeView for Mermaid render/edit
│   │   ├── imagePaste.ts        # Clipboard/drop local image -> Base64 data URI plugin
│   │   └── sourceToggle.ts      # Optional WYSIWYG <-> raw Markdown toggle
│   ├── persistence/
│   │   └── autoSave.ts          # Debounced auto-save & close/blur flush logic
│   ├── window/
│   │   └── titlebar.ts          # Minimal custom titlebar (title, pin, read-only lock, source toggle, close)
│   └── styles/
│       ├── tokens.css           # Typography, colors, light/dark variables
│       └── editor.css           # Typora-like clean prose, Mermaid, slash menu styles
├── src-tauri/                   # Rust Tauri v2 backend
│   ├── Cargo.toml
│   ├── tauri.conf.json          # Window defaults, NSIS/MSI .md file association
│   └── src/
│       ├── main.rs              # Entry point
│       ├── lib.rs               # Tauri builder, single-instance CLI arg routing
│       ├── commands.rs          # IPC: read/write .md, scratchpads & session load/save, read image as base64
│       └── window_mgr.rs        # Spawn independent windows per file path or scratchpad
├── tests/                       # Frontend unit/integration tests (Vitest)
├── mise.toml                    # Pin mise-managed Node 26.13.1 & pnpm 12.23.0
├── SPEC.md                      # This specification
└── package.json
```

## Code Style

### Conventions
- **TypeScript**: Strict mode (`"strict": true`), explicit return types on exported functions, small pure helpers for Markdown/Base64/debounce logic so they are unit-testable outside WebView2.
- **Rust**: Standard `rustfmt`, `clippy` clean with `-D warnings`, explicit `Result<T, String>` (or typed `thiserror` mapped to `String`) at Tauri command boundaries, validate paths before disk I/O.
- **IPC Contract**: Frontend never touches raw OS paths directly via arbitrary Node APIs; all file reads/writes go through typed Tauri `invoke` commands.

### Example Snippet (Clipboard/File Image to Base64 Data URI)

```ts
const SUPPORTED_IMAGE_MIME = new Map<string, string>([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['svg', 'image/svg+xml'],
]);

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode image as Base64 data URL'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

export function inferImageMimeFromPath(filePath: string): string | null {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  return SUPPORTED_IMAGE_MIME.get(ext) ?? null;
}
```

## Testing Strategy

- **Rust Unit Tests (`cargo test`)**:
  - Path resolution & deduplication (opening the same `.md` path twice focuses existing window rather than spawning conflicting writers).
  - Scratchpad path handling & atomic file write (`write temp + rename` or safe overwrite so crashes don't truncate files).
  - Local image file -> Base64 data URL helper validation and size/type guards.
- **Frontend Unit Tests (`vitest`)**:
  - Debounced auto-save state machine (ensuring flush on close/blur and no duplicate redundant writes).
  - Slash command filtering & insertion descriptors.
  - Base64 data URL conversion & paste event filtering (image blobs vs. text vs. local image file paths).
  - Markdown round-trip preservation for Mermaid blocks and `data:image/...;base64,...` image syntax.
- **Manual Smoke Verification (Windows Tauri Runtime)**:
  - Double-clicking `.md` from Windows Explorer (and passing CLI path) opens rendered document.
  - Pasting screenshot & local image file embeds `data:image/...;base64,...` and survives app restart.
  - Pinning window keeps it above IDE/browser; closing scratchpad and reopening restores exact text with zero dialogs.

## Boundaries

- **Always**:
  - Persist all file and scratchpad changes silently with zero confirmation dialogs on close.
  - Convert pasted/dropped images into `data:image/...;base64,...` embedded directly in Markdown; never write relative asset folders or external image links.
  - Deduplicate open windows by canonical file path (opening an already-open `.md` focuses that window instead of creating two writers to the same file).
  - Run `cargo test`, `pnpm test`, and `pnpm check` before marking any task complete.
- **Ask First**:
  - Adding new Rust crates or npm dependencies beyond the core Tauri/Milkdown/Mermaid stack.
  - Changing the Markdown AST schema or auto-save storage location (`%APPDATA%/marknote/`).
  - Introducing background system tray daemons or global OS hotkeys.
- **Never**:
  - Show "Do you want to save changes?" modal dialogs on window close.
  - Build a plugin marketplace/extension API, workspace folder sidebar, or multi-tab container inside a single window.
  - Store or transmit notes to any remote server or cloud service.
  - Skip failing tests or weaken TypeScript/Clippy checks to pass builds.

## Success Criteria

1. **Cold Launch & Multi-Scratchpad Hot-Exit**:
   - Launching MarkNote with no arguments opens in `< 1s` (release build) and restores **all previously unclosed scratchpad windows** (if none exist yet, opens one clean Scratchpad).
   - Typing text in any scratchpad and closing the app (or closing the last scratchpad window) triggers zero confirmation prompts; relaunching restores all unclosed scratchpad windows and their exact Markdown content.
   - Pressing `Ctrl+N` spawns a new independent scratchpad window tracked in `%APPDATA%/marknote/session.json`; closing a non-last scratchpad window removes it from the active session.
2. **Double-Click `.md` Association & Multi-Window**:
   - Passing a `.md` file path (or double-clicking a `.md` file after install/association) opens a dedicated independent window showing the rendered document.
   - Opening a second `.md` file (or opening a new scratchpad while a `.md` window is open) creates a separate independent window; opening the *same* `.md` file focuses the existing window.
3. **Always-On-Top Floating Mode & Read-Only Lock**:
   - Clicking the titlebar pin button (or pressing `Ctrl+Shift+P`) toggles `alwaysOnTop`, keeping the window above other applications, with compact chrome (`titlebar <= 36px`) suitable for pinning requirement docs.
   - Clicking the titlebar read-only lock icon toggles editable vs. read-only mode so pinned `.md` requirement docs cannot be accidentally modified.
4. **Typora-Like Editing, Source Toggle, Mermaid & Base64 Images**:
   - CommonMark + GFM elements (headings, bold/italic, lists, task checkboxes, blockquotes, tables, fenced code blocks) render inline in a single pane without split preview.
   - Pressing `Ctrl+/` (or clicking the titlebar source icon) toggles cleanly between WYSIWYG mode and raw Markdown source mode while preserving cursor/document state.
   - `` ```mermaid `` code blocks render into inline SVG diagrams and can be clicked/toggled to edit the Mermaid text.
   - Existing `![alt](data:image/...;base64,...)` images render inline; pasting an image from clipboard or dropping a local image file converts it into a Base64 data URI embedded directly in the Markdown document.
   - Typing `/` opens a responsive slash command menu supporting at least: Heading 1–3, Bullet List, Ordered List, Task List, Code Block, Mermaid Block, Table, Blockquote, Divider.
5. **Silent Auto-Save**:
   - Edits to an opened `.md` file (when not locked read-only) persist automatically to disk within `500ms` of typing pause and immediately on window close/blur, without altering unrelated Markdown syntax (such as existing Mermaid blocks or Base64 images).

## Out of Scope (Deferred)

- **Plugin / Extension Ecosystem**: Explicitly excluded to keep the app Notepad-minimal.
- **Sidebar File Tree / Knowledge Graph / Multi-Tab UI**: Independent multi-window model is used instead.
- **Image Compression / Local Asset Folder / Cloud Image Hosting**: V1 embeds raw Base64 directly; automatic image resizing/compression is deferred to V2 if `.md` file size becomes a pain point.
- **PDF / DOCX / HTML Export**: Deferred to V2; V1 focuses on reading, pinning, and writing `.md`.
- **LaTeX Math (`KaTeX` / `MathJax`)**: Not requested in V1; deferred to V2.
- **External Disk Conflict Resolution / Live File Watcher**: Auto-reloading a pinned `.md` when modified externally (e.g. `git pull`) is deferred to V2 (or minimal read-only/reload button if needed later).

## Open Questions

None — all open questions resolved and folded into V1 scope. Ready for approval to proceed to Phase 2 (Plan).
