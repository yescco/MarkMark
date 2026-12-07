# MarkMark

[![standard-readme compliant](https://img.shields.io/badge/readme%20style-standard-brightgreen.svg?style=flat-square)](https://github.com/RichardLitt/standard-readme)

> Minimal Typora-like Markdown desktop reader and scratchpad built with Tauri.

MarkMark is a notepad-lightweight Markdown desktop application focused on three everyday workflows: opening local `.md` / `.markdown` files in compact standalone windows, pinning specs or diagrams always-on-top alongside your IDE, and jotting down quick notes in persistent scratchpads with zero save/close prompts.

## Table of Contents

- [Background](#background)
- [Install](#install)
  - [Windows Installer](#windows-installer)
  - [Build from Source](#build-from-source)
- [Usage](#usage)
  - [Core Workflows](#core-workflows)
  - [Editor Capabilities](#editor-capabilities)
  - [Keyboard Shortcuts](#keyboard-shortcuts)
- [Architecture](#architecture)
- [Contributing](#contributing)
- [License](#license)

## Background

Full-featured knowledge-base apps and heavy IDEs often feel oversized when you simply want to read a specification, preview a Mermaid diagram, or keep a temporary note floating above other windows.

MarkMark keeps the surface area intentionally restrained:

- **Single-column WYSIWYG**: Powered by [Milkdown](https://milkdown.dev/), giving a seamless live-rendered reading and writing experience without split panes or a persistent file-tree sidebar.
- **Independent multi-window model**: Each document or scratchpad lives in its own 34px-titlebar frameless window rather than a multi-tab workspace.
- **Self-contained documents**: Pasted or dropped images are embedded directly as Base64 `data:` URIs inside the Markdown document—no external asset folders or broken relative paths.
- **Zero-friction persistence**: Atomic auto-save for `.md` files and hot-exit persistence for scratchpads mean closing a window never interrupts you with a confirmation dialog.

## Install

### Windows Installer

Download the latest signed Windows installer (`.msi` or NSIS `.exe`) from the [GitHub Releases](https://github.com/yescco/MarkMark/releases) page. The installer registers file associations for `.md` and `.markdown` files and enables silent signature-verified in-app updates.

### Build from Source

Prerequisites:

- [Node.js](https://nodejs.org/) (`26.13.1` per [`mise.toml`](mise.toml))
- [pnpm](https://pnpm.io/) (`12.23.0` per [`mise.toml`](mise.toml))
- [Rust](https://www.rust-lang.org/tools/install) stable toolchain and [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/)

Clone the repository and install dependencies:

```sh
git clone https://github.com/yescco/MarkMark.git
cd MarkMark
pnpm install --frozen-lockfile
```

Run in development mode:

```sh
pnpm tauri dev
```

Build the production desktop bundle:

```sh
pnpm tauri build
```

## Usage

### Core Workflows

- **Open local Markdown files**: Double-click any `.md` or `.markdown` file (via file association) or pass file paths on the command line:

  ```sh
  markmark path/to/notes.md
  ```

  A single running instance coordinates window creation and focuses the existing window if the file is already open.
- **Scratchpad & Hot-Exit**: Launch MarkMark without file arguments to open or restore active scratchpads automatically across restarts.
- **Always-On-Top & Read-Only**: Use the titlebar buttons to pin a compact window above other apps or lock the document to Read-Only mode to prevent accidental edits.
- **In-App Updates**: MarkMark checks for updates silently on startup. When a new signed release is available, an update icon appears in the titlebar; clicking it flushes all open files and scratchpads, installs the update, and restarts.

### Editor Capabilities

- **GFM & Embedded HTML**: Supports headings, task checkboxes, tables with floating row/column controls, blockquotes, fenced code blocks, and sanitized embedded HTML (such as `<details>`/`<summary>`, alignment blocks, linked badges, inline tags like `<kbd>`, `<sub>`, `<sup>`, `<mark>`, and HTML comments).
- **`/` Slash Commands**: Type `/` in the editor to insert Heading 1–3, Bullet List, Ordered List, Task List, Code Block, Mermaid Diagram, Table, Blockquote, or Divider.
- **Inline Mermaid Diagrams**: ```` ```mermaid ```` code blocks render lazily as inline SVG diagrams with click-to-edit source toggling and non-crashing inline syntax error messages.
- **Base64 Images**: Paste screenshots from the clipboard or drag-and-drop local image files (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`) directly into the editor or source view to embed them as Base64 data URIs.
- **Silent Auto-Save**: Changes debounce-save automatically (350 ms) and flush on window blur or close.

### Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+/` (`Cmd+/`) | Toggle raw Markdown source mode |
| `Ctrl+Shift+P` (`Cmd+Shift+P`) | Toggle Always-On-Top window pin |
| `Ctrl+N` (`Cmd+N`) | Open a new scratchpad window |
| `/` | Open the slash command menu |

## Architecture

MarkMark is split into a TypeScript/Vite frontend and a Rust/Tauri 2 desktop host. See [`docs/architecture.md`](docs/architecture.md) for full product scope, non-goals, and module responsibilities.

```text
src/
  editor/       # Milkdown setup, slash menu, Mermaid node, table controls, Base64 image paste, HTML support, source toggle
  persistence/  # Debounced auto-save controller
  window/       # Custom 34px frameless titlebar & keyboard shortcuts
  styles/       # Design tokens, titlebar styles, and editor typography
src-tauri/
  src/          # Single-instance forwarding, multi-window manager, atomic file I/O, hot-exit session store, updater
```

## Contributing

Contributions are welcome via issues and pull requests. Before submitting changes, please run the frontend and Rust verification suites:

```sh
pnpm test
pnpm check
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

See [`CHANGELOG.md`](CHANGELOG.md) for release history and [`.github/workflows/release.yml`](.github/workflows/release.yml) for the tag-triggered Windows release pipeline.

## License

No license file has been added to this repository yet. All rights reserved by the authors unless a license is explicitly added.
