// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from '../src/editor/setup';
import {
  createSourceToggleController,
  type SourceToggleController,
} from '../src/editor/sourceToggle';
import { createAutoSaveController } from '../src/persistence/autoSave';
import {
  createTitlebarController,
  isSourceShortcut,
  type TitlebarController,
} from '../src/window/titlebar';

const RICH_MARKDOWN = [
  '# Spec Note',
  '',
  '| Key | Value |',
  '| --- | --- |',
  '| mode | pinned |',
  '',
  '```mermaid',
  'flowchart LR',
  '  A[Read] --> B[Edit]',
  '```',
  '',
  '![pixel](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=)',
].join('\n');

describe('sourceToggle', () => {
  let root: HTMLDivElement;
  let scrollContainer: HTMLDivElement;
  let editorHost: HTMLDivElement;
  let titlebar: TitlebarController | null = null;
  let editor: MarkNoteEditorHandle | null = null;
  let sourceToggle: SourceToggleController | null = null;

  beforeEach(() => {
    root = document.createElement('div');
    scrollContainer = document.createElement('div');
    editorHost = document.createElement('div');
    scrollContainer.appendChild(editorHost);
    root.appendChild(scrollContainer);
    document.body.appendChild(root);
  });

  afterEach(async () => {
    vi.useRealTimers();
    sourceToggle?.destroy();
    sourceToggle = null;
    titlebar?.destroy();
    titlebar = null;
    if (editor) {
      await editor.destroy();
      editor = null;
    }
    document.body.innerHTML = '';
  });

  it('toggles between WYSIWYG and raw Markdown source via button and Ctrl+/', async () => {
    editor = await createMarkNoteEditor({
      root: editorHost,
      initialMarkdown: RICH_MARKDOWN,
    });

    sourceToggle = createSourceToggleController({
      container: scrollContainer,
      editorHost,
      editor,
    });

    titlebar = createTitlebarController({
      container: root,
      title: 'spec.md',
      onSourceModeChange: async (enabled) => {
        await sourceToggle?.setSourceMode(enabled);
      },
    });

    const sourceBtn = root.querySelector<HTMLButtonElement>('[data-action="source"]');
    const textarea = scrollContainer.querySelector<HTMLTextAreaElement>(
      '.marknote-source-editor',
    );

    expect(sourceBtn).not.toBeNull();
    expect(sourceBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(textarea).not.toBeNull();
    expect(textarea?.hidden).toBe(true);
    expect(editorHost.hidden).toBe(false);
    expect(sourceToggle.isSourceMode()).toBe(false);

    sourceBtn?.click();
    await Promise.resolve();

    expect(sourceToggle.isSourceMode()).toBe(true);
    expect(titlebar.getState().sourceMode).toBe(true);
    expect(sourceBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(sourceBtn?.dataset.active).toBe('true');
    expect(editorHost.hidden).toBe(true);
    expect(textarea?.hidden).toBe(false);
    expect(textarea?.value).toContain('# Spec Note');
    expect(textarea?.value).toContain('```mermaid');
    expect(textarea?.value).toContain('data:image/png;base64,iVBORw0KGgo');

    const ctrlSlash = {
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      key: '/',
      preventDefault: vi.fn(),
    };
    expect(isSourceShortcut(ctrlSlash)).toBe(true);
    expect(titlebar.handleKeyDown(ctrlSlash)).toBe(true);
    expect(ctrlSlash.preventDefault).toHaveBeenCalledTimes(1);
    await Promise.resolve();

    expect(sourceToggle.isSourceMode()).toBe(false);
    expect(titlebar.getState().sourceMode).toBe(false);
    expect(editorHost.hidden).toBe(false);
    expect(textarea?.hidden).toBe(true);
  });

  it('syncs source edits to auto-save and reflects them back in WYSIWYG', async () => {
    vi.useFakeTimers();
    const onSave = vi.fn(async () => undefined);
    const readOnly = false;

    const autoSave = createAutoSaveController({
      delayMs: 350,
      initialContent: '# Start',
      isReadOnly: () => readOnly,
      onSave,
    });

    editor = await createMarkNoteEditor({
      root: editorHost,
      initialMarkdown: '# Start',
      onChange: (md) => {
        if (!readOnly) {
          autoSave.scheduleSave(md);
        }
      },
    });

    sourceToggle = createSourceToggleController({
      container: scrollContainer,
      editorHost,
      editor,
      onChange: (md) => {
        if (!readOnly) {
          autoSave.scheduleSave(md);
        }
      },
      onBlur: () => {
        void autoSave.flush();
      },
    });

    await sourceToggle.setSourceMode(true);
    const textarea = scrollContainer.querySelector<HTMLTextAreaElement>(
      '.marknote-source-editor',
    )!;

    textarea.value = '# Edited in Source\n\n- [x] Persisted';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));

    expect(sourceToggle.getMarkdown()).toBe('# Edited in Source\n\n- [x] Persisted');

    await vi.advanceTimersByTimeAsync(350);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('# Edited in Source\n\n- [x] Persisted');

    await sourceToggle.setSourceMode(false);
    expect(editorHost.querySelector('h1')?.textContent).toBe('Edited in Source');
    expect(editor.getMarkdown()).toContain('- [x] Persisted');

    autoSave.dispose();
  });

  it('enforces read-only lock in raw source mode and suppresses edits', async () => {
    const onChange = vi.fn();

    editor = await createMarkNoteEditor({
      root: editorHost,
      initialMarkdown: '# Locked Doc',
      onChange,
    });

    sourceToggle = createSourceToggleController({
      container: scrollContainer,
      editorHost,
      editor,
      onChange,
    });

    titlebar = createTitlebarController({
      container: root,
      title: 'locked.md',
      onReadOnlyChange: (next) => {
        sourceToggle?.setReadOnly(next);
      },
      onSourceModeChange: async (enabled) => {
        await sourceToggle?.setSourceMode(enabled);
      },
    });

    titlebar.setReadOnly(true);
    await titlebar.setSourceMode(true);

    const textarea = scrollContainer.querySelector<HTMLTextAreaElement>(
      '.marknote-source-editor',
    )!;
    expect(textarea.readOnly).toBe(true);
    expect(textarea.dataset.readonly).toBe('true');

    textarea.value = '# Mutated';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onChange).not.toHaveBeenCalled();

    // Toggling back while locked keeps original document intact
    await titlebar.setSourceMode(false);
    expect(editor.getMarkdown()).toContain('# Locked Doc');
    expect(editor.isReadOnly()).toBe(true);

    // Locking while already in source mode updates textarea.readOnly immediately
    titlebar.setReadOnly(false);
    await titlebar.setSourceMode(true);
    expect(textarea.readOnly).toBe(false);
    titlebar.setReadOnly(true);
    expect(textarea.readOnly).toBe(true);
  });

  it('preserves source edits made before enabling read-only lock', async () => {
    editor = await createMarkNoteEditor({
      root: editorHost,
      initialMarkdown: '# Before Edit',
    });

    sourceToggle = createSourceToggleController({
      container: scrollContainer,
      editorHost,
      editor,
    });

    await sourceToggle.setSourceMode(true);
    const textarea = scrollContainer.querySelector<HTMLTextAreaElement>(
      '.marknote-source-editor',
    )!;

    textarea.value = '# Edited Before Lock';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));

    sourceToggle.setReadOnly(true);
    expect(sourceToggle.getMarkdown()).toBe('# Edited Before Lock');

    await sourceToggle.setSourceMode(false);
    expect(editor.getMarkdown()).toContain('# Edited Before Lock');
    expect(editor.isReadOnly()).toBe(true);
  });
});
