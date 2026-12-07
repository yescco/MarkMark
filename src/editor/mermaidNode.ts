import { codeBlockSchema } from '@milkdown/preset-commonmark';
import type { Node as ProseMirrorNode } from '@milkdown/prose/model';
import type { EditorView, NodeView, NodeViewConstructor } from '@milkdown/prose/view';
import { $view, type $View } from '@milkdown/utils';

export type MermaidRenderer = (id: string, code: string) => Promise<string>;

let mermaidModulePromise: Promise<typeof import('mermaid')['default']> | null = null;
let mermaidInitializedTheme: 'dark' | 'default' | null = null;
let mermaidRenderSeq = 0;

function getPreferredMermaidTheme(): 'dark' | 'default' {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'default';
}

export async function renderMermaidSvg(id: string, code: string): Promise<string> {
  if (!mermaidModulePromise) {
    mermaidModulePromise = import('mermaid').then((mod) => mod.default);
  }
  const mermaid = await mermaidModulePromise;
  const theme = getPreferredMermaidTheme();
  if (mermaidInitializedTheme !== theme) {
    mermaid.initialize({
      startOnLoad: false,
      theme,
      securityLevel: 'strict',
    });
    mermaidInitializedTheme = theme;
  }

  try {
    const result = await mermaid.render(id, code);
    return result.svg;
  } catch (err) {
    if (typeof document !== 'undefined') {
      document.getElementById(`d${id}`)?.remove();
    }
    throw err;
  }
}

export function isMermaidLanguage(language: unknown): boolean {
  return typeof language === 'string' && language.trim().toLowerCase() === 'mermaid';
}

function nextMermaidElementId(): string {
  mermaidRenderSeq += 1;
  return `marknote_mermaid_${mermaidRenderSeq}`;
}

function formatLanguageClass(language: unknown): string {
  const lang = typeof language === 'string' ? language.trim() : '';
  return lang ? `language-${lang}` : '';
}

function createPlainCodeBlockView(initialNode: ProseMirrorNode): NodeView {
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  const initialClass = formatLanguageClass(initialNode.attrs.language);
  if (initialClass) {
    code.className = initialClass;
  }
  pre.appendChild(code);

  return {
    dom: pre,
    contentDOM: code,
    update: (updatedNode: ProseMirrorNode): boolean => {
      if (updatedNode.type !== initialNode.type || isMermaidLanguage(updatedNode.attrs.language)) {
        return false;
      }
      code.className = formatLanguageClass(updatedNode.attrs.language);
      return true;
    },
  };
}

function createInteractiveMermaidView(
  initialNode: ProseMirrorNode,
  view: EditorView,
  getPos: () => number | undefined,
  renderer: MermaidRenderer,
): NodeView {
  let currentNode = initialNode;
  let editing = false;
  let destroyed = false;
  let renderVersion = 0;
  let lastRenderedCode: string | null = null;

  const dom = document.createElement('div');
  dom.className = 'marknote-mermaid-block';
  dom.contentEditable = 'false';
  dom.dataset.mermaidState = 'preview';

  const toolbar = document.createElement('div');
  toolbar.className = 'marknote-mermaid-toolbar';

  const badge = document.createElement('span');
  badge.className = 'marknote-mermaid-badge';
  badge.textContent = 'Mermaid';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'marknote-mermaid-edit-btn';
  editBtn.textContent = 'Edit';

  toolbar.append(badge, editBtn);

  const preview = document.createElement('div');
  preview.className = 'marknote-mermaid-preview';
  preview.title = 'Click to edit Mermaid diagram';

  const errorEl = document.createElement('div');
  errorEl.className = 'marknote-mermaid-error';
  errorEl.hidden = true;

  const textarea = document.createElement('textarea');
  textarea.className = 'marknote-mermaid-editor';
  textarea.spellcheck = false;
  textarea.hidden = true;
  textarea.setAttribute('aria-label', 'Mermaid diagram source');

  dom.append(toolbar, preview, errorEl, textarea);

  const syncTextareaHeight = (): void => {
    textarea.style.height = 'auto';
    if (textarea.scrollHeight > 0) {
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  };

  const commitSource = (nextCode: string): void => {
    if (!view.editable || nextCode === currentNode.textContent) {
      return;
    }
    const pos = getPos();
    if (pos == null) {
      return;
    }
    const from = pos + 1;
    const to = pos + currentNode.nodeSize - 1;
    const tr = view.state.tr;
    if (nextCode.length > 0) {
      tr.replaceWith(from, to, view.state.schema.text(nextCode));
    } else {
      tr.delete(from, to);
    }
    view.dispatch(tr);
  };

  const renderDiagram = async (codeText: string): Promise<void> => {
    const version = ++renderVersion;
    lastRenderedCode = codeText;

    if (!codeText.trim()) {
      if (destroyed || version !== renderVersion) {
        return;
      }
      dom.dataset.mermaidState = 'empty';
      errorEl.hidden = true;
      errorEl.textContent = '';
      preview.hidden = false;
      preview.textContent = 'Empty Mermaid diagram — click to edit';
      return;
    }

    try {
      const svg = await renderer(nextMermaidElementId(), codeText);
      if (destroyed || version !== renderVersion || editing) {
        return;
      }
      dom.dataset.mermaidState = 'preview';
      errorEl.hidden = true;
      errorEl.textContent = '';
      preview.hidden = false;
      preview.innerHTML = svg;
    } catch (err) {
      if (destroyed || version !== renderVersion || editing) {
        return;
      }
      dom.dataset.mermaidState = 'error';
      preview.hidden = true;
      preview.innerHTML = '';
      errorEl.hidden = false;
      errorEl.textContent =
        err instanceof Error ? `Mermaid syntax error: ${err.message}` : String(err);
    }
  };

  const enterEditMode = (): void => {
    if (!view.editable || editing) {
      return;
    }
    editing = true;
    dom.dataset.mermaidState = 'editing';
    editBtn.textContent = 'Done';
    preview.hidden = true;
    errorEl.hidden = true;
    textarea.value = currentNode.textContent;
    textarea.hidden = false;
    syncTextareaHeight();
    textarea.focus();
  };

  const exitEditMode = (restoreEditorFocus = false): void => {
    if (!editing) {
      return;
    }
    commitSource(textarea.value);
    editing = false;
    editBtn.textContent = 'Edit';
    textarea.hidden = true;
    void renderDiagram(currentNode.textContent);
    if (restoreEditorFocus) {
      view.focus();
    }
  };

  const handlePreviewClick = (): void => {
    enterEditMode();
  };

  const handleErrorClick = (): void => {
    enterEditMode();
  };

  const handleEditBtnMouseDown = (event: MouseEvent): void => {
    // Prevent blurring the textarea before click runs
    event.preventDefault();
  };

  const handleEditBtnClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    if (editing) {
      exitEditMode(true);
    } else {
      enterEditMode();
    }
  };

  const handleTextareaInput = (): void => {
    syncTextareaHeight();
    commitSource(textarea.value);
  };

  const handleTextareaBlur = (): void => {
    exitEditMode(false);
  };

  const handleTextareaKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      exitEditMode(true);
    }
  };

  preview.addEventListener('click', handlePreviewClick);
  errorEl.addEventListener('click', handleErrorClick);
  editBtn.addEventListener('mousedown', handleEditBtnMouseDown);
  editBtn.addEventListener('click', handleEditBtnClick);
  textarea.addEventListener('input', handleTextareaInput);
  textarea.addEventListener('blur', handleTextareaBlur);
  textarea.addEventListener('keydown', handleTextareaKeyDown);

  void renderDiagram(currentNode.textContent);

  return {
    dom,
    update: (updatedNode: ProseMirrorNode): boolean => {
      if (updatedNode.type !== currentNode.type || !isMermaidLanguage(updatedNode.attrs.language)) {
        return false;
      }
      currentNode = updatedNode;
      if (editing) {
        if (textarea.value !== updatedNode.textContent) {
          textarea.value = updatedNode.textContent;
          syncTextareaHeight();
        }
        return true;
      }
      if (updatedNode.textContent !== lastRenderedCode) {
        void renderDiagram(updatedNode.textContent);
      }
      return true;
    },
    stopEvent: (event: Event): boolean => {
      const target = event.target as Node | null;
      if (!target) {
        return false;
      }
      return target === textarea || target === editBtn || editBtn.contains(target);
    },
    ignoreMutation: (): boolean => true,
    destroy: (): void => {
      destroyed = true;
      preview.removeEventListener('click', handlePreviewClick);
      errorEl.removeEventListener('click', handleErrorClick);
      editBtn.removeEventListener('mousedown', handleEditBtnMouseDown);
      editBtn.removeEventListener('click', handleEditBtnClick);
      textarea.removeEventListener('input', handleTextareaInput);
      textarea.removeEventListener('blur', handleTextareaBlur);
      textarea.removeEventListener('keydown', handleTextareaKeyDown);
    },
  };
}

export function createMermaidCodeBlockView(
  renderer: MermaidRenderer = renderMermaidSvg,
): $View<typeof codeBlockSchema.node, NodeViewConstructor> {
  return $view(codeBlockSchema.node, () => {
    return (
      initialNode: ProseMirrorNode,
      view: EditorView,
      getPos: () => number | undefined,
    ): NodeView => {
      if (!isMermaidLanguage(initialNode.attrs.language)) {
        return createPlainCodeBlockView(initialNode);
      }
      return createInteractiveMermaidView(initialNode, view, getPos, renderer);
    };
  });
}
