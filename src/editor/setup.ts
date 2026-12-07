import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  editorViewOptionsCtx,
  remarkStringifyOptionsCtx,
  rootCtx,
} from '@milkdown/core';
import { history } from '@milkdown/plugin-history';
import { listener, listenerCtx } from '@milkdown/plugin-listener';
import { commonmark, listItemSchema } from '@milkdown/preset-commonmark';
import { gfm } from '@milkdown/preset-gfm';
import type { EditorView } from '@milkdown/prose/view';
import { $view, getMarkdown, replaceAll } from '@milkdown/utils';
import { configureHtmlSupport, htmlSupportPlugins } from './htmlSupport';
import { createImagePastePlugin, type ReadImageAsBase64 } from './imagePaste';
import { createMermaidCodeBlockView, type MermaidRenderer } from './mermaidNode';
import { configureSlashMenu, slashPlugin } from './slashMenu';
import { createTableControlsPlugin } from './tableControls';

const taskListItemView = $view(listItemSchema.node, () => (initialNode, view, getPos) => {
  let currentNode = initialNode;

  if (initialNode.attrs.checked == null) {
    const dom = document.createElement('li');
    return {
      dom,
      contentDOM: dom,
      update: (updatedNode) =>
        updatedNode.type === currentNode.type && updatedNode.attrs.checked == null,
    };
  }

  const dom = document.createElement('li');
  dom.dataset.itemType = 'task';
  dom.dataset.checked = String(Boolean(initialNode.attrs.checked));

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'marknote-task-checkbox';
  checkbox.checked = Boolean(initialNode.attrs.checked);
  checkbox.contentEditable = 'false';

  checkbox.addEventListener('change', () => {
    if (!view.editable) {
      checkbox.checked = Boolean(currentNode.attrs.checked);
      return;
    }
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (pos == null) {
      return;
    }
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, {
        ...currentNode.attrs,
        checked: checkbox.checked,
      }),
    );
  });

  const contentDOM = document.createElement('div');
  contentDOM.className = 'marknote-task-content';
  dom.append(checkbox, contentDOM);

  return {
    dom,
    contentDOM,
    update: (updatedNode) => {
      if (updatedNode.type !== currentNode.type || updatedNode.attrs.checked == null) {
        return false;
      }
      currentNode = updatedNode;
      const checked = Boolean(updatedNode.attrs.checked);
      checkbox.checked = checked;
      dom.dataset.checked = String(checked);
      return true;
    },
    ignoreMutation: (mutation) =>
      mutation.target === checkbox ||
      (mutation.type !== 'selection' && !contentDOM.contains(mutation.target)),
  };
});

export interface CreateEditorOptions {
  root: HTMLElement;
  initialMarkdown?: string;
  readOnly?: boolean;
  onChange?: (markdown: string) => void;
  onBlur?: () => void;
  mermaidRenderer?: MermaidRenderer;
  readImageAsBase64?: ReadImageAsBase64;
}

export interface MarkNoteEditorHandle {
  getMarkdown: () => string;
  setMarkdown: (markdown: string) => Promise<void>;
  isReadOnly: () => boolean;
  setReadOnly: (readOnly: boolean) => void;
  getView: () => EditorView;
  focus: () => void;
  destroy: () => Promise<void>;
}

export async function createMarkNoteEditor(
  options: CreateEditorOptions,
): Promise<MarkNoteEditorHandle> {
  let readOnly = options.readOnly ?? false;
  let suppressChange = false;

  const syncReadOnlyAttribute = (): void => {
    options.root.dataset.readonly = readOnly ? 'true' : 'false';
  };
  syncReadOnlyAttribute();

  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, options.root);
      ctx.set(defaultValueCtx, options.initialMarkdown ?? '');
      ctx.update(remarkStringifyOptionsCtx, (prev) => ({
        ...prev,
        bullet: '-' as const,
        rule: '-' as const,
      }));
      ctx.update(editorViewOptionsCtx, (prev) => ({
        ...prev,
        attributes: {
          class: 'marknote-prosemirror',
          spellcheck: 'false',
        },
        editable: () => !readOnly,
      }));

      const listenerManager = ctx.get(listenerCtx);
      listenerManager.markdownUpdated((_ctx, markdown, prevMarkdown) => {
        if (suppressChange || readOnly || markdown === prevMarkdown) {
          return;
        }
        options.onChange?.(markdown);
      });

      if (options.onBlur) {
        listenerManager.blur(() => {
          options.onBlur?.();
        });
      }

      configureSlashMenu(ctx);
      configureHtmlSupport(ctx);
    })
    .use(commonmark)
    .use(gfm)
    .use(htmlSupportPlugins)
    .use(taskListItemView)
    .use(createMermaidCodeBlockView(options.mermaidRenderer))
    .use(createImagePastePlugin({ readImageAsBase64: options.readImageAsBase64 }))
    .use(slashPlugin)
    .use(createTableControlsPlugin())
    .use(history)
    .use(listener)
    .create();

  const getView = (): EditorView => editor.ctx.get(editorViewCtx);

  return {
    getMarkdown: (): string => editor.action(getMarkdown()),
    setMarkdown: async (markdown: string): Promise<void> => {
      suppressChange = true;
      try {
        editor.action(replaceAll(markdown, true));
      } finally {
        suppressChange = false;
      }
    },
    isReadOnly: (): boolean => readOnly,
    setReadOnly: (next: boolean): void => {
      readOnly = next;
      syncReadOnlyAttribute();
      const view = getView();
      view.setProps({
        editable: () => !readOnly,
      });
      view.dispatch(view.state.tr.setMeta('addToHistory', false));
    },
    getView,
    focus: (): void => {
      getView().focus();
    },
    destroy: async (): Promise<void> => {
      await editor.destroy();
    },
  };
}
