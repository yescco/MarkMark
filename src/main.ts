import './styles/tokens.css';
import './styles/editor.css';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { createMarkNoteEditor } from './editor/setup';
import { createAutoSaveController } from './persistence/autoSave';

export function getAppTitle(documentName?: string): string {
  const trimmed = documentName?.trim();
  return trimmed ? `${trimmed} - MarkNote` : 'MarkNote';
}

export function getFileBasename(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? filePath;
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

  let initialMarkdown = '';
  let displayName: string | undefined;

  if (launch.mode === 'file' && launch.filePath) {
    displayName = getFileBasename(launch.filePath);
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
  const scrollContainer = document.createElement('main');
  scrollContainer.className = 'marknote-editor-scroll';

  const editorHost = document.createElement('div');
  editorHost.className = 'marknote-editor-host';

  scrollContainer.appendChild(editorHost);
  root.appendChild(scrollContainer);

  let editorReadOnly = false;
  const autoSave = createAutoSaveController({
    delayMs: 350,
    initialContent: initialMarkdown,
    isReadOnly: () => editorReadOnly,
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

  const editor = await createMarkNoteEditor({
    root: editorHost,
    initialMarkdown,
    onChange: (markdown) => {
      editorReadOnly = editor.isReadOnly();
      autoSave.scheduleSave(markdown);
    },
    onBlur: () => {
      void autoSave.flush().catch(() => undefined);
    },
  });

  window.addEventListener('keydown', (event) => {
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
    void autoSave.flush().catch(() => undefined);
  });

  if (tauri) {
    const appWindow = getCurrentWebviewWindow();
    let closing = false;
    await appWindow.onCloseRequested(async (event) => {
      if (closing) {
        return;
      }
      closing = true;
      event.preventDefault();
      try {
        await autoSave.flush();
        if (launch.mode === 'scratchpad') {
          await invoke('prepare_scratchpad_close', {
            id: launch.scratchpadId,
          });
        }
      } catch (err) {
        console.error('Failed to flush auto-save on close:', err);
      } finally {
        autoSave.dispose();
        await appWindow.destroy();
      }
    });
  }
}

if (typeof document !== 'undefined') {
  void bootstrap();
}
