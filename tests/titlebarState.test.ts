// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from '../src/editor/setup';
import { createAutoSaveController } from '../src/persistence/autoSave';
import {
  TITLEBAR_HEIGHT_PX,
  createTitlebarController,
  isPinShortcut,
  type TitlebarController,
} from '../src/window/titlebar';

describe('titlebarState', () => {
  let container: HTMLDivElement;
  let titlebar: TitlebarController | null = null;
  let editor: MarkNoteEditorHandle | null = null;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    vi.useRealTimers();
    titlebar?.destroy();
    titlebar = null;
    if (editor) {
      await editor.destroy();
      editor = null;
    }
    document.body.innerHTML = '';
  });

  it('renders compact draggable titlebar with document title and save status dot', () => {
    expect(TITLEBAR_HEIGHT_PX).toBeLessThanOrEqual(36);

    titlebar = createTitlebarController({
      container,
      title: 'requirements.md',
      subtitle: 'D:\\docs\\requirements.md',
    });

    const header = container.querySelector<HTMLElement>('.marknote-titlebar');
    const dragRegion = container.querySelector<HTMLElement>('.marknote-titlebar-drag');
    const titleEl = container.querySelector<HTMLElement>('.marknote-titlebar-title');
    const saveDot = container.querySelector<HTMLElement>('.marknote-save-dot');
    const pinBtn = container.querySelector<HTMLButtonElement>('[data-action="pin"]');

    expect(header).not.toBeNull();
    expect(dragRegion?.hasAttribute('data-tauri-drag-region')).toBe(true);
    expect(titleEl?.hasAttribute('data-tauri-drag-region')).toBe(true);
    expect(pinBtn?.hasAttribute('data-tauri-drag-region')).toBe(false);
    expect(titleEl?.textContent).toBe('requirements.md');
    expect(titleEl?.title).toBe('D:\\docs\\requirements.md');
    expect(saveDot?.dataset.status).toBe('saved');

    titlebar.setSaveStatus('dirty');
    expect(saveDot?.dataset.status).toBe('dirty');

    titlebar.setSaveStatus('saving');
    expect(saveDot?.dataset.status).toBe('saving');

    titlebar.setSaveStatus('error');
    expect(saveDot?.dataset.status).toBe('error');

    titlebar.setTitle('Scratchpad');
    expect(titleEl?.textContent).toBe('Scratchpad');
    expect(titleEl?.hasAttribute('title')).toBe(false);
  });

  it('toggles always-on-top pin via button click and Ctrl+Shift+P and rolls back on failure', async () => {
    const onPinChange = vi.fn(async () => undefined);
    titlebar = createTitlebarController({
      container,
      title: 'Scratchpad',
      onPinChange,
    });

    const pinBtn = container.querySelector<HTMLButtonElement>('[data-action="pin"]');
    expect(pinBtn).not.toBeNull();
    expect(pinBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(pinBtn?.dataset.active).toBe('false');

    pinBtn?.click();
    await Promise.resolve();
    expect(onPinChange).toHaveBeenNthCalledWith(1, true);
    expect(titlebar.getState().pinned).toBe(true);
    expect(pinBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(pinBtn?.dataset.active).toBe('true');

    const ctrlShiftP = {
      ctrlKey: true,
      metaKey: false,
      shiftKey: true,
      altKey: false,
      key: 'P',
      preventDefault: vi.fn(),
    };
    expect(isPinShortcut(ctrlShiftP)).toBe(true);
    expect(titlebar.handleKeyDown(ctrlShiftP)).toBe(true);
    expect(ctrlShiftP.preventDefault).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(onPinChange).toHaveBeenNthCalledWith(2, false);
    expect(titlebar.getState().pinned).toBe(false);

    const ctrlP = {
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      key: 'p',
      preventDefault: vi.fn(),
    };
    expect(titlebar.handleKeyDown(ctrlP)).toBe(false);
    expect(ctrlP.preventDefault).not.toHaveBeenCalled();

    onPinChange.mockRejectedValueOnce(new Error('IPC error'));
    await expect(titlebar.setPinned(true)).rejects.toThrow('IPC error');
    expect(titlebar.getState().pinned).toBe(false);
    expect(pinBtn?.getAttribute('aria-pressed')).toBe('false');
  });

  it('toggles read-only lock, disables editor editability, and blocks auto-save while locked', async () => {
    vi.useFakeTimers();

    const editorHost = document.createElement('div');
    document.body.appendChild(editorHost);

    const onSave = vi.fn(async () => undefined);
    let readOnly = false;
    let titlebarRef: TitlebarController | null = null;

    const autoSave = createAutoSaveController({
      delayMs: 350,
      initialContent: '# Spec',
      isReadOnly: () => readOnly,
      onSave,
      onStatusChange: (status) => titlebarRef?.setSaveStatus(status),
    });

    editor = await createMarkNoteEditor({
      root: editorHost,
      initialMarkdown: '# Spec',
      readOnly,
      onChange: (markdown) => {
        if (readOnly) {
          return;
        }
        autoSave.scheduleSave(markdown);
      },
    });

    titlebar = createTitlebarController({
      container,
      title: 'spec.md',
      onReadOnlyChange: (next) => {
        readOnly = next;
        editor?.setReadOnly(next);
      },
    });
    titlebarRef = titlebar;

    const lockBtn = container.querySelector<HTMLButtonElement>('[data-action="lock"]');
    const roPill = container.querySelector<HTMLElement>('.marknote-titlebar-ro-pill');

    expect(editor.isReadOnly()).toBe(false);
    expect(editor.getView().editable).toBe(true);
    expect(roPill?.hidden).toBe(true);

    autoSave.scheduleSave('# Spec\n\nPending before lock');
    lockBtn?.click();

    expect(titlebar.getState().readOnly).toBe(true);
    expect(lockBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(lockBtn?.dataset.active).toBe('true');
    expect(roPill?.hidden).toBe(false);
    expect(editor.isReadOnly()).toBe(true);
    expect(editor.getView().editable).toBe(false);

    await vi.advanceTimersByTimeAsync(500);
    await autoSave.flush();
    expect(onSave).not.toHaveBeenCalled();

    lockBtn?.click();
    expect(titlebar.getState().readOnly).toBe(false);
    expect(editor.isReadOnly()).toBe(false);
    expect(editor.getView().editable).toBe(true);
    expect(roPill?.hidden).toBe(true);

    autoSave.scheduleSave('# Spec\n\nUnlocked edit');
    await vi.advanceTimersByTimeAsync(350);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('# Spec\n\nUnlocked edit');

    autoSave.dispose();
  });

  it('invokes minimize and close callbacks and cleans up on destroy', () => {
    const onMinimize = vi.fn();
    const onClose = vi.fn();

    titlebar = createTitlebarController({
      container,
      title: 'notes.md',
      onMinimize,
      onClose,
    });

    container.querySelector<HTMLButtonElement>('[data-action="minimize"]')?.click();
    container.querySelector<HTMLButtonElement>('[data-action="close"]')?.click();

    expect(onMinimize).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    titlebar.destroy();
    titlebar = null;
    expect(container.querySelector('.marknote-titlebar')).toBeNull();
  });

  it('shows icon-only update button only when an update is available and guards duplicate clicks', async () => {
    const onUpdateClick = vi.fn(async () => undefined);

    titlebar = createTitlebarController({
      container,
      title: 'notes.md',
      onUpdateClick,
    });

    const updateBtn = container.querySelector<HTMLButtonElement>('[data-action="update"]');
    expect(updateBtn).not.toBeNull();
    expect(updateBtn?.hidden).toBe(true);
    expect(updateBtn?.textContent).toBe('');
    expect(updateBtn?.dataset.status).toBe('idle');

    updateBtn?.click();
    expect(onUpdateClick).not.toHaveBeenCalled();

    titlebar.setUpdateStatus({ status: 'available', version: '0.1.2' });
    expect(updateBtn?.hidden).toBe(false);
    expect(updateBtn?.disabled).toBe(false);
    expect(updateBtn?.dataset.status).toBe('available');
    expect(updateBtn?.title).toBe('Update to v0.1.2');

    updateBtn?.click();
    await Promise.resolve();
    expect(onUpdateClick).toHaveBeenCalledTimes(1);

    titlebar.setUpdateStatus({ status: 'downloading', version: '0.1.2' });
    expect(updateBtn?.hidden).toBe(false);
    expect(updateBtn?.disabled).toBe(true);
    expect(updateBtn?.title).toBe('Downloading update...');

    updateBtn?.click();
    expect(onUpdateClick).toHaveBeenCalledTimes(1);

    titlebar.setUpdateStatus({ status: 'idle' });
    expect(updateBtn?.hidden).toBe(true);
  });
});
