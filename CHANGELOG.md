# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-07

### Added
- **In-app auto-updater**: Silent single-flight update check on startup via `tauri-plugin-updater`, an icon-only titlebar update indicator (`Update to vX.Y.Z`), click-to-download signature verification, and pre-restart auto-save flush preserving open scratchpads in `session.json`.
- **Windows Draft Release workflow**: GitHub Actions workflow triggered on `v*.*.*` tags to validate checks, sign NSIS/MSI bundles, and create Draft GitHub Releases with `latest.json`.

### Changed
- **App icon**: Redesigned app icon with minimalist serif-M tile.

## [0.1.1] - 2026-12-07

### Fixed
- **Embedded HTML & `<details>` rendering**: Render `<details>` / `<summary>` blocks (both multi-block Markdown containers and single-block containers), aligned block containers (`<div align="...">`, `<center>`, `<p align="...">`), linked badge images (`<a><img></a>`), table `<img>` tags, inline formatting HTML tags (`<b>`, `<kbd>`, `<u>`, `<sub>`, `<sup>`, `<mark>`, `<br/>`), and hidden HTML comments (`<!-- ... -->`) in WYSIWYG mode while preserving Markdown round-tripping.
- **HTML sanitization**: Added allowlist-based HTML and inline CSS sanitization blocking `<script>`, `<iframe>`, `on*` event attributes, unsafe CSS (`url(...)`, `expression(...)`, escapes), and `javascript:` / `vbscript:` links, while enforcing `rel="noopener noreferrer"` on `target="_blank"` links.

## [0.1.0] - 2026-12-07

### Added
- **Typora-style WYSIWYG Markdown editor**: Single-pane Milkdown GFM editor supporting headings, task checkboxes, tables, blockquotes, fenced code blocks, and lossless Markdown round-tripping.
- **Inline Mermaid diagrams**: Automatic lazy SVG rendering for ```` ```mermaid ```` blocks with click-to-edit source mode and non-crashing inline syntax error notices.
- **Zero-asset Base64 images**: Clipboard screenshot paste and local image drag-and-drop (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`) embed directly as `data:image/...;base64,...` data URIs.
- **Keyboard-first `/` slash commands & table controls**: Floating `/` command menu for inserting headings, lists, checklists, code/Mermaid blocks, tables, blockquotes, and dividers, plus floating row/column table actions.
- **Raw Markdown source toggle**: Switch cleanly between WYSIWYG and raw Markdown text with `Ctrl+/` or the titlebar button.
- **Compact floating window chrome**: 34px frameless custom titlebar with save-status indicator, Always-On-Top pin (`Ctrl+Shift+P`), and Read-Only lock to prevent accidental edits.
- **Multi-window `.md` opening & silent auto-save**: Open `.md`/`.markdown` files in independent windows with canonical path deduplication, single-instance forwarding, atomic writes, and silent flush on blur/close.
- **Multi-scratchpad hot-exit**: Launch without arguments to restore active scratchpads across restarts, open new scratchpads with `Ctrl+N`, and close without confirmation prompts.
- **Windows desktop packaging**: App icons and `.md`/`.markdown` bundle file associations for MSI and NSIS installers.
