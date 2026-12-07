import type { MarkNoteEditorHandle } from './setup';

export interface SourceToggleOptions {
  container: HTMLElement;
  editorHost: HTMLElement;
  editor: MarkNoteEditorHandle;
  readOnly?: boolean;
  onChange?: (markdown: string) => void;
  onBlur?: () => void;
}

export interface SourceToggleController {
  isSourceMode: () => boolean;
  setSourceMode: (enabled: boolean) => Promise<void>;
  toggleSourceMode: () => Promise<boolean>;
  setReadOnly: (readOnly: boolean) => void;
  getMarkdown: () => string;
  destroy: () => void;
}

export function createSourceToggleController(
  options: SourceToggleOptions,
): SourceToggleController {
  let sourceMode = false;
  let readOnly = options.readOnly ?? options.editor.isReadOnly();
  let enteredMarkdown = '';
  let latestEditableMarkdown = '';
  let dirty = false;

  const textarea = document.createElement('textarea');
  textarea.className = 'marknote-source-editor';
  textarea.spellcheck = false;
  textarea.hidden = true;
  textarea.setAttribute('aria-label', 'Markdown source editor');

  const syncReadOnly = (): void => {
    textarea.readOnly = readOnly;
    textarea.dataset.readonly = String(readOnly);
  };
  syncReadOnly();

  const syncTextareaHeight = (): void => {
    textarea.style.height = 'auto';
    if (textarea.scrollHeight > 0) {
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  };

  options.container.appendChild(textarea);

  const handleInput = (): void => {
    if (readOnly || !sourceMode) {
      return;
    }
    dirty = true;
    latestEditableMarkdown = textarea.value;
    syncTextareaHeight();
    options.onChange?.(latestEditableMarkdown);
  };

  const handleBlur = (): void => {
    if (!sourceMode) {
      return;
    }
    options.onBlur?.();
  };

  textarea.addEventListener('input', handleInput);
  textarea.addEventListener('blur', handleBlur);

  const setSourceMode = async (enabled: boolean): Promise<void> => {
    if (sourceMode === enabled) {
      return;
    }

    if (enabled) {
      enteredMarkdown = options.editor.getMarkdown();
      latestEditableMarkdown = enteredMarkdown;
      textarea.value = enteredMarkdown;
      dirty = false;
      syncReadOnly();
      options.editorHost.hidden = true;
      textarea.hidden = false;
      sourceMode = true;
      syncTextareaHeight();
      textarea.focus();
      return;
    }

    if (dirty && latestEditableMarkdown !== enteredMarkdown) {
      await options.editor.setMarkdown(latestEditableMarkdown);
    }

    textarea.hidden = true;
    options.editorHost.hidden = false;
    sourceMode = false;
    dirty = false;
    options.editor.setReadOnly(readOnly);
    options.editor.focus();
  };

  const toggleSourceMode = async (): Promise<boolean> => {
    const next = !sourceMode;
    await setSourceMode(next);
    return next;
  };

  const setReadOnly = (next: boolean): void => {
    readOnly = next;
    syncReadOnly();
    options.editor.setReadOnly(next);
  };

  const getMarkdown = (): string => {
    if (sourceMode) {
      return dirty ? latestEditableMarkdown : enteredMarkdown;
    }
    return options.editor.getMarkdown();
  };

  const destroy = (): void => {
    textarea.removeEventListener('input', handleInput);
    textarea.removeEventListener('blur', handleBlur);
    textarea.remove();
  };

  return {
    isSourceMode: (): boolean => sourceMode,
    setSourceMode,
    toggleSourceMode,
    setReadOnly,
    getMarkdown,
    destroy,
  };
}
