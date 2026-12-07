# MarkNote V1 — Task Checklist

Plan reference: [plan.md](plan.md) | Spec reference: [SPEC.md](../SPEC.md)

---

## Task 1: Initialize Git and scaffold `mise.toml`, Vite + TypeScript + Vitest, and Tauri v2 Rust host

**Description:** Initialize the Git repository with `.gitignore`, configure `mise.toml` (`node 26.13.1`, `pnpm 12.23.0`), `package.json` (Vite, TypeScript, ESLint, Vitest, Tauri v2 API/CLI), and `src-tauri/` (Tauri v2 `Cargo.toml`, `tauri.conf.json`, capabilities, and minimal bootstrap window) so both Rust and frontend toolchains build and run tests cleanly.

**Acceptance criteria:**
- [x] Git repository is initialized on `main` with `.gitignore` excluding `node_modules/`, `dist/`, and `src-tauri/target/`
- [x] `mise exec -- pnpm install` installs dependencies without errors
- [x] Minimal Tauri window compiles cleanly (`cargo check` / `pnpm build`)
- [x] Baseline `vitest` and `cargo test` commands execute and pass

**Verification:**
- [x] Tests pass: `mise exec -- pnpm test` and `cargo test --manifest-path src-tauri/Cargo.toml`
- [x] Checks pass: `mise exec -- pnpm check`, `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`, and `cargo fmt --manifest-path src-tauri/Cargo.toml --check`
- [x] Build succeeds: `mise exec -- pnpm build`

**Dependencies:** None

**Files likely touched:**
- `mise.toml`
- `package.json`
- `tsconfig.json`
- `index.html`
- `src/main.ts`
- `src-tauri/Cargo.toml`
- `src-tauri/tauri.conf.json`
- `src-tauri/capabilities/default.json`
- `src-tauri/src/main.rs`
- `src-tauri/src/lib.rs`

**Estimated scope:** Medium (scaffold files across root + `src-tauri/`)

---

## Task 2: Implement Typora-style Milkdown GFM editor core and prose styling

**Description:** Integrate Milkdown (`@milkdown/core`, `@milkdown/preset-commonmark`, `@milkdown/preset-gfm`, `@milkdown/plugin-history`, `@milkdown/plugin-listener`) into `src/editor/setup.ts` with clean Typora-inspired single-pane CSS typography (`tokens.css`, `editor.css`) and verify lossless Markdown round-tripping.

**Acceptance criteria:**
- [x] Headings, bold/italic, links, bullet/ordered lists, task checkboxes, blockquotes, tables, and fenced code blocks render and edit inline in a single pane
- [x] `getMarkdown()` / `setMarkdown()` round-trip preserves GFM tables, task lists, `` ```mermaid `` blocks, and `data:image/...;base64,...` image syntax
- [x] Editor supports toggling editable vs. read-only mode cleanly

**Verification:**
- [x] Tests pass: `mise exec -- pnpm test -- tests/editorSetup.test.ts`
- [x] Checks pass: `mise exec -- pnpm check`
- [ ] Manual check: Typing Markdown shortcuts (`# `, `- [ ] `, `` ``` ``, `> `) converts inline like Typora

**Dependencies:** Task 1

**Files likely touched:**
- `src/editor/setup.ts`
- `src/styles/tokens.css`
- `src/styles/editor.css`
- `src/main.ts`
- `tests/editorSetup.test.ts`

**Estimated scope:** Medium (5 files)

---

## Task 3: Implement independent multi-window `.md` opening, path deduplication, and silent auto-save

**Description:** Implement Rust IPC commands (`read_markdown_file`, `write_markdown_file_atomic`) and multi-window management (`window_mgr.rs` + `single_instance.rs`) so CLI/Explorer `.md` paths open in independent windows (or focus the existing window if the canonical path is already open), and wire frontend debounced `autoSave.ts` that flushes silently on blur and window close with zero confirmation dialogs.

**Acceptance criteria:**
- [x] Passing a `.md` path at launch or via second-instance invocation opens an independent window bound to that file
- [x] Opening the exact same canonical `.md` path focuses the existing window instead of opening a duplicate writer
- [x] Edits auto-save atomically within ~400ms of typing pause and flush immediately on `blur` / `closeRequested` with zero modal prompts

**Verification:**
- [x] Tests pass: `cargo test --manifest-path src-tauri/Cargo.toml` and `mise exec -- pnpm test -- tests/autoSave.test.ts`
- [x] Checks pass: `mise exec -- pnpm check` and `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`
- [ ] Manual check: Launch with a sample `.md` file, edit, close immediately, reopen and confirm edits persisted

**Dependencies:** Task 1, Task 2

**Files likely touched:**
- `src-tauri/src/commands.rs`
- `src-tauri/src/window_mgr.rs`
- `src-tauri/src/single_instance.rs`
- `src-tauri/src/lib.rs`
- `src/persistence/autoSave.ts`
- `tests/autoSave.test.ts`

**Estimated scope:** Medium (5 files)

---

## Checkpoint: After Tasks 1–3
- [x] `cargo test`, `cargo clippy`, `pnpm test`, and `pnpm check` all pass
- [ ] Opening a `.md` file spawns an independent window and auto-saves edits silently on close

---

## Task 4: Implement multi-scratchpad hot-exit session persistence (`session.json` + `Ctrl+N`)

**Description:** Add `%APPDATA%/marknote/session.json` and `%APPDATA%/marknote/scratchpads/<id>.md` persistence in Rust so launching without file arguments restores all unclosed scratchpad windows (or opens one fresh scratchpad if none exist). Support `Ctrl+N` to spawn a new independent scratchpad window, removing closed scratchpads from `session.json` only when other windows remain open so closing the app/last window preserves all active scratchpads.

**Acceptance criteria:**
- [ ] Launching with no CLI args restores all active scratchpad IDs from `session.json` into independent windows (or opens 1 new scratchpad on first run)
- [ ] Pressing `Ctrl+N` opens a new tracked scratchpad window and saves its content independently
- [ ] Closing a non-last scratchpad window removes it from `session.json`; closing the last window / quitting preserves all unclosed scratchpad windows for next launch without dialogs

**Verification:**
- [ ] Tests pass: `cargo test --manifest-path src-tauri/Cargo.toml` (unit tests for `session.json` transitions: first launch, `Ctrl+N`, close non-last, close last)
- [ ] Checks pass: `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings` and `mise exec -- pnpm check`
- [ ] Manual check: Open 2 scratchpads, edit both, quit/close last window, relaunch and verify both restore with exact text

**Dependencies:** Task 3

**Files likely touched:**
- `src-tauri/src/session.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/window_mgr.rs`
- `src-tauri/src/lib.rs`
- `src/main.ts`

**Estimated scope:** Medium (5 files)

---

## Task 5: Build compact custom titlebar with Always-On-Top Pin (`Ctrl+Shift+P`) and Read-Only Lock

**Description:** Replace heavy native window chrome with a compact (`<= 36px`) frameless custom titlebar containing window drag region, document filename/scratchpad title, subtle save-status dot, Always-On-Top Pin toggle (`Ctrl+Shift+P`), Read-Only Lock toggle, and Minimize/Close controls. Ensure Read-Only Lock disables editing and blocks auto-save while active.

**Acceptance criteria:**
- [ ] Titlebar height is `<= 36px`, draggable, and displays filename (or `Scratchpad`)
- [ ] Pin button and `Ctrl+Shift+P` toggle Tauri `setAlwaysOnTop` with clear active visual state
- [ ] Read-Only Lock icon toggles editor editability and suppresses auto-save writes while locked

**Verification:**
- [ ] Tests pass: `mise exec -- pnpm test -- tests/titlebarState.test.ts`
- [ ] Checks pass: `mise exec -- pnpm check`
- [ ] Manual check: Pin a `.md` window above another app, toggle Read-Only Lock, verify typing is blocked and window remains on top

**Dependencies:** Task 3, Task 4

**Files likely touched:**
- `src/window/titlebar.ts`
- `src/styles/titlebar.css`
- `src/main.ts`
- `src-tauri/tauri.conf.json`
- `tests/titlebarState.test.ts`

**Estimated scope:** Medium (5 files)

---

## Task 6: Implement `Ctrl+/` WYSIWYG ↔ raw Markdown source view toggle

**Description:** Add `src/editor/sourceToggle.ts` and a titlebar source toggle button + `Ctrl+/` shortcut to switch cleanly between Milkdown WYSIWYG mode and a clean monospace raw Markdown editor, syncing document content bidirectionally and respecting Read-Only Lock and silent auto-save.

**Acceptance criteria:**
- [ ] `Ctrl+/` and the titlebar source icon toggle between WYSIWYG and raw Markdown text without losing edits
- [ ] Edits made in raw source mode trigger the same debounced auto-save and reflect immediately when toggling back to WYSIWYG
- [ ] Read-Only Lock makes the raw source view read-only as well

**Verification:**
- [ ] Tests pass: `mise exec -- pnpm test -- tests/sourceToggle.test.ts`
- [ ] Checks pass: `mise exec -- pnpm check`
- [ ] Manual check: Toggle `Ctrl+/` on a doc with Mermaid/tables/Base64, edit Markdown directly, toggle back and verify rendered output

**Dependencies:** Task 2, Task 5

**Files likely touched:**
- `src/editor/sourceToggle.ts`
- `src/window/titlebar.ts`
- `src/styles/editor.css`
- `src/main.ts`
- `tests/sourceToggle.test.ts`

**Estimated scope:** Medium (5 files)

---

## Checkpoint: After Tasks 4–6
- [ ] All Rust and Vitest tests pass, `clippy` and `tsc` clean
- [ ] Multi-scratchpad hot-exit, always-on-top pinning, read-only lock, and `Ctrl+/` source toggle all work end-to-end

---

## Task 7: Implement inline Mermaid diagram NodeView (SVG render + click-to-edit)

**Description:** Build a custom Milkdown/ProseMirror NodeView (`src/editor/mermaidNode.ts`) for fenced code blocks with `language === "mermaid"`. Render diagrams lazily via `mermaid` 11.x into crisp inline SVG (handling invalid syntax gracefully with an inline error notice), and allow clicking/activating edit mode (when not read-only) to modify raw Mermaid code and re-render on blur/`Escape`.

**Acceptance criteria:**
- [ ] Opening a `.md` file with `` ```mermaid `` blocks renders inline SVG diagrams automatically
- [ ] Clicking a rendered diagram (when unlocked) opens its Mermaid source editor; blurring or pressing `Escape` re-renders the SVG and updates Markdown
- [ ] Invalid Mermaid syntax shows a non-crashing inline error without corrupting the underlying Markdown code block

**Verification:**
- [ ] Tests pass: `mise exec -- pnpm test -- tests/mermaidNode.test.ts`
- [ ] Checks pass: `mise exec -- pnpm check`
- [ ] Manual check: Open a requirement `.md` containing flowchart + sequence Mermaid blocks, edit one inline, reload and verify

**Dependencies:** Task 2

**Files likely touched:**
- `src/editor/mermaidNode.ts`
- `src/editor/setup.ts`
- `src/styles/editor.css`
- `tests/mermaidNode.test.ts`

**Estimated scope:** Medium (4 files)

---

## Task 8: Implement Base64 image rendering and clipboard/drop local image → Base64 embedding

**Description:** Ensure `![alt](data:image/...;base64,...)` images render cleanly inline in WYSIWYG, and add a ProseMirror paste/drop handler (`src/editor/imagePaste.ts`) plus Rust `read_image_as_base64` IPC command so pasting clipboard screenshots or dropping local image files converts them directly into Base64 data URIs embedded in Markdown without creating local image folders or file path references.

**Acceptance criteria:**
- [ ] Existing `data:image/...;base64,...` images in `.md` files render inline with clean max-width responsive sizing
- [ ] Pasting an image from clipboard inserts `![image](data:image/png;base64,...)` (or matching MIME) into Markdown
- [ ] Drag-and-dropping (or pasting) a local `.png`/`.jpg`/`.webp`/`.gif`/`.svg` file converts its bytes via Rust IPC to Base64 data URI and embeds it in Markdown (no local path link inserted)

**Verification:**
- [ ] Tests pass: `cargo test --manifest-path src-tauri/Cargo.toml` and `mise exec -- pnpm test -- tests/imagePaste.test.ts`
- [ ] Checks pass: `mise exec -- pnpm check` and `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`
- [ ] Manual check: Paste a screenshot and drop a local `.png` into a note, toggle `Ctrl+/` to verify Base64 Markdown syntax, reopen file and verify image renders

**Dependencies:** Task 2, Task 3

**Files likely touched:**
- `src/editor/imagePaste.ts`
- `src/editor/setup.ts`
- `src-tauri/src/commands.rs`
- `src/styles/editor.css`
- `tests/imagePaste.test.ts`

**Estimated scope:** Medium (5 files)

---

## Task 9: Implement `/` slash command floating menu

**Description:** Integrate `@milkdown/plugin-slash` with a minimal keyboard-first floating command palette (`src/editor/slashMenu.ts`) triggered when typing `/` at line start or after whitespace, supporting live filtering and `ArrowUp`/`ArrowDown`/`Enter`/`Escape` navigation for Heading 1–3, Bullet List, Ordered List, Task List, Code Block, Mermaid Diagram, Table, Blockquote, and Divider.

**Acceptance criteria:**
- [ ] Typing `/` opens the floating command menu anchored near the caret without stealing focus improperly
- [ ] Typing after `/` filters items; `Enter` or click removes the `/query` text and inserts the chosen block (including `` ```mermaid `` block)
- [ ] `Escape` or Backspace past `/` closes the menu cleanly

**Verification:**
- [ ] Tests pass: `mise exec -- pnpm test -- tests/slashMenu.test.ts`
- [ ] Checks pass: `mise exec -- pnpm check`
- [ ] Manual check: Use `/` commands to insert heading, task list, table, and Mermaid diagram in one flow

**Dependencies:** Task 2, Task 7

**Files likely touched:**
- `src/editor/slashMenu.ts`
- `src/editor/setup.ts`
- `src/styles/editor.css`
- `tests/slashMenu.test.ts`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Tasks 7–9
- [ ] All unit tests (`cargo test`, `pnpm test`) and lint/type checks (`clippy`, `pnpm check`) pass
- [ ] Mermaid, Base64 paste/drop, and `/` slash commands all work smoothly together

---

## Task 10: Configure Windows `.md` file association, release build, and end-to-end verification

**Description:** Configure `tauri.conf.json` Windows bundle `fileAssociations` for `.md` / `.markdown`, add a clean minimal app icon, run `mise exec -- pnpm tauri build` to verify release packaging, and perform final end-to-end verification against all [SPEC.md](../SPEC.md) success criteria.

**Acceptance criteria:**
- [ ] `src-tauri/tauri.conf.json` defines `.md` / `.markdown` file associations for Windows bundle
- [ ] `mise exec -- pnpm tauri build` completes cleanly and produces runnable Windows binary/installer
- [ ] Full test & lint suite passes (`cargo test`, `cargo clippy`, `pnpm test`, `pnpm check`)

**Verification:**
- [ ] Tests pass: `cargo test --manifest-path src-tauri/Cargo.toml && mise exec -- pnpm test`
- [ ] Checks pass: `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings && cargo fmt --manifest-path src-tauri/Cargo.toml --check && mise exec -- pnpm check`
- [ ] Build succeeds: `mise exec -- pnpm tauri build`
- [ ] Manual check: Verify cold launch speed, `.md` open, pin + read-only lock, Mermaid + Base64 paste, `/` slash commands, and multi-scratchpad hot-exit on the built binary

**Dependencies:** Tasks 3–9

**Files likely touched:**
- `src-tauri/tauri.conf.json`
- `src-tauri/icons/*`
- `tasks/todo.md`

**Estimated scope:** Small (2-3 config/asset items + full verification)
