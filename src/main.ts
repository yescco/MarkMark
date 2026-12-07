import './styles/tokens.css';
import './styles/titlebar.css';
import './styles/editor.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import {
  imageAltFromName,
  inferImageMimeFromPath,
  insertImagePaths,
  type ReadImageAsBase64,
} from './editor/imagePaste';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from './editor/setup';
import { createSourceToggleController, type SourceToggleController } from './editor/sourceToggle';
import { createAutoSaveController } from './persistence/autoSave';
import { createTitlebarController, type UpdateStatus } from './window/titlebar';

export function getAppTitle(documentName?: string): string {
  const trimmed = documentName?.trim();
  return trimmed ? `${trimmed} - MarkMark` : 'MarkMark';
}

export function getFileBasename(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? filePath;
}

export function installContextMenuBlocker(target: EventTarget): () => void {
  const handleContextMenu = (event: Event): void => {
    event.preventDefault();
  };
  target.addEventListener('contextmenu', handleContextMenu, { capture: true });
  return () => {
    target.removeEventListener('contextmenu', handleContextMenu, { capture: true });
  };
}

export interface WindowLaunchParams {
  mode: 'file' | 'scratchpad';
  filePath?: string;
  scratchpadId: string;
}

export function parseWindowLaunchParams(search: string): WindowLaunchParams {
  const params = new URLSearchParams(search);
  const rawMode = params.get('mode');
  const filePath = params.get('path')?.trim() ?? '';
  if (rawMode === 'file' && filePath) {
    return {
      mode: 'file',
      filePath,
      scratchpadId: 'default',
    };
  }
  return {
    mode: 'scratchpad',
    scratchpadId: params.get('id')?.trim() || 'default',
  };
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function bootstrap(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }

  const launch = parseWindowLaunchParams(window.location.search);
  const tauri = isTauriRuntime();
  const appWindow = tauri ? getCurrentWebviewWindow() : null;

  let initialMarkdown = '';
  let displayName: string;
  let subtitle: string | undefined;

  if (launch.mode === 'file' && launch.filePath) {
    displayName = getFileBasename(launch.filePath);
    subtitle = launch.filePath;
    if (tauri) {
      initialMarkdown = await invoke<string>('read_markdown_file', {
        path: launch.filePath,
      });
    }
  } else {
    displayName = 'Scratchpad';
    if (tauri) {
      initialMarkdown = await invoke<string>('read_scratchpad', {
        id: launch.scratchpadId,
      });
    }
  }

  document.title = getAppTitle(displayName);

  root.innerHTML = '';

  let readOnly = false;
  let editor: MarkNoteEditorHandle | null = null;
  let sourceToggle: SourceToggleController | null = null;

  const titlebar = createTitlebarController({
    container: root,
    title: displayName,
    subtitle,
    onPinChange: async (pinned) => {
      if (appWindow) {
        await appWindow.setAlwaysOnTop(pinned);
      }
    },
    onReadOnlyChange: (nextReadOnly) => {
      readOnly = nextReadOnly;
      if (sourceToggle) {
        sourceToggle.setReadOnly(nextReadOnly);
      } else {
        editor?.setReadOnly(nextReadOnly);
      }
    },
    onSourceModeChange: async (enabled) => {
      if (sourceToggle) {
        await sourceToggle.setSourceMode(enabled);
      }
    },
    onUpdateClick: async () => {
      if (tauri) {
        await invoke('install_update');
      }
    },
    onMinimize: async () => {
      if (appWindow) {
        await appWindow.minimize();
      }
    },
    onClose: async () => {
      if (appWindow) {
        await appWindow.close();
      }
    },
  });

  const scrollContainer = document.createElement('main');
  scrollContainer.className = 'marknote-editor-scroll';

  const editorHost = document.createElement('div');
  editorHost.className = 'marknote-editor-host';

  scrollContainer.appendChild(editorHost);
  root.appendChild(scrollContainer);

  const autoSave = createAutoSaveController({
    delayMs: 350,
    initialContent: initialMarkdown,
    isReadOnly: () => readOnly,
    onStatusChange: (status) => {
      titlebar.setSaveStatus(status);
    },
    onSave: async (content) => {
      if (!tauri) {
        return;
      }
      if (launch.mode === 'file' && launch.filePath) {
        await invoke('write_markdown_file_atomic', {
          path: launch.filePath,
          content,
        });
      } else {
        await invoke('write_scratchpad', {
          id: launch.scratchpadId,
          content,
        });
      }
    },
  });

  const readImageAsBase64: ReadImageAsBase64 | undefined = tauri
    ? (path: string) => invoke<string>('read_image_as_base64', { path })
    : undefined;

  editor = await createMarkNoteEditor({
    root: editorHost,
    initialMarkdown,
    readOnly,
    readImageAsBase64,
    onChange: (markdown) => {
      if (readOnly) {
        return;
      }
      autoSave.scheduleSave(markdown);
    },
    onBlur: () => {
      if (!readOnly && sourceToggle) {
        autoSave.scheduleSave(sourceToggle.getMarkdown());
      }
      void autoSave.flush().catch(() => undefined);
    },
  });

  sourceToggle = createSourceToggleController({
    container: scrollContainer,
    editorHost,
    editor,
    readOnly,
    onChange: (markdown) => {
      if (readOnly) {
        return;
      }
      autoSave.scheduleSave(markdown);
    },
    onBlur: () => {
      void autoSave.flush().catch(() => undefined);
    },
  });

  const flushLatestAutoSave = async (): Promise<void> => {
    if (!readOnly && sourceToggle) {
      autoSave.scheduleSave(sourceToggle.getMarkdown());
    }
    await autoSave.flush();
  };

  if (editor.isReadOnly() !== readOnly) {
    editor.setReadOnly(readOnly);
  }

  window.addEventListener('keydown', (event) => {
    if (titlebar.handleKeyDown(event)) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault();
        if (tauri) {
          void invoke('create_scratchpad_window');
        }
      }
    }
  });

  window.addEventListener('blur', () => {
    void flushLatestAutoSave().catch(() => undefined);
  });

  if (appWindow) {
    const unlistenUpdateStatus = await listen<UpdateStatus>(
      'markmark://update-status',
      (event) => {
        titlebar.setUpdateStatus(event.payload);
      },
    );

    const unlistenFlushBeforeUpdate = await listen<{ requestId: number }>(
      'markmark://flush-before-update',
      async (event) => {
        try {
          await flushLatestAutoSave();
        } catch (err) {
          console.error('Failed to flush auto-save before update:', err);
        } finally {
          await invoke('ack_update_flush', {
            requestId: event.payload.requestId,
            windowLabel: appWindow.label,
          }).catch(() => undefined);
        }
      },
    );

    void invoke<UpdateStatus>('get_update_status')
      .then((status) => {
        titlebar.setUpdateStatus(status);
      })
      .catch(() => undefined);

    if (readImageAsBase64) {
      await appWindow.onDragDropEvent(async (event) => {
        if (event.payload.type !== 'drop' || readOnly || !editor) {
          return;
        }
        const imagePaths = event.payload.paths.filter(
          (p) => inferImageMimeFromPath(p) !== null,
        );
        if (imagePaths.length === 0) {
          return;
        }
        try {
          if (sourceToggle?.isSourceMode()) {
            const snippets: string[] = [];
            for (const imagePath of imagePaths) {
              const dataUrl = await readImageAsBase64(imagePath);
              snippets.push(`![${imageAltFromName(imagePath)}](${dataUrl})`);
            }
            const textarea = scrollContainer.querySelector<HTMLTextAreaElement>(
              '.marknote-source-editor',
            );
            if (textarea && snippets.length > 0) {
              const start = textarea.selectionStart ?? textarea.value.length;
              const end = textarea.selectionEnd ?? start;
              const insertion = snippets.join('\n');
              textarea.setRangeText(insertion, start, end, 'end');
              textarea.dispatchEvent(new Event('input', { bubbles: true }));
            }
            return;
          }
          await insertImagePaths(editor.getView(), imagePaths, readImageAsBase64);
        } catch (err) {
          console.error('Failed to embed dropped image:', err);
        }
      });
    }

    let closing = false;
    await appWindow.onCloseRequested(async (event) => {
      if (closing) {
        return;
      }
      closing = true;
      event.preventDefault();
      try {
        await flushLatestAutoSave();
        if (launch.mode === 'scratchpad') {
          await invoke('prepare_scratchpad_close', {
            id: launch.scratchpadId,
          });
        }
      } catch (err) {
        console.error('Failed to flush auto-save on close:', err);
      } finally {
        unlistenUpdateStatus();
        unlistenFlushBeforeUpdate();
        autoSave.dispose();
        sourceToggle?.destroy();
        titlebar.destroy();
        await appWindow.destroy();
      }
    });
  }
}

if (typeof document !== 'undefined') {
  installContextMenuBlocker(document);
  void bootstrap();
}
