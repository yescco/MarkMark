// @vitest-environment jsdom
import { TextSelection } from '@milkdown/prose/state';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from '../src/editor/setup';
import {
  extractSlashQuery,
  filterSlashItems,
  SLASH_COMMAND_ITEMS,
} from '../src/editor/slashMenu';

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function typeIntoEditor(editor: MarkNoteEditorHandle, text: string): void {
  const view = editor.getView();
  view.focus();
  const { from, to } = view.state.selection;
  view.dispatch(view.state.tr.insertText(text, from, to));
}

function sendEditorKey(editor: MarkNoteEditorHandle, key: string): boolean {
  const view = editor.getView();
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  return Boolean(view.someProp('handleKeyDown', (fn) => fn(view, event)));
}

describe('slashMenu', () => {
  let editor: MarkNoteEditorHandle | null = null;

  beforeAll(() => {
    const zeroRect = {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;

    if (typeof Range !== 'undefined') {
      if (!Range.prototype.getClientRects) {
        Range.prototype.getClientRects = () => [zeroRect] as unknown as DOMRectList;
      }
      if (!Range.prototype.getBoundingClientRect) {
        Range.prototype.getBoundingClientRect = () => zeroRect;
      }
    }
  });

  afterEach(async () => {
    if (editor) {
      await editor.destroy();
      editor = null;
    }
    document.body.innerHTML = '';
  });

  it('extracts slash query only at line start or after whitespace and filters commands', () => {
    expect(extractSlashQuery('/')).toEqual({ query: '', slashLength: 1 });
    expect(extractSlashQuery('/mer')).toEqual({ query: 'mer', slashLength: 4 });
    expect(extractSlashQuery('hello /tab')).toEqual({ query: 'tab', slashLength: 4 });
    expect(extractSlashQuery('https://example.com')).toBeNull();
    expect(extractSlashQuery('foo/bar')).toBeNull();
    expect(extractSlashQuery('plain text')).toBeNull();

    expect(SLASH_COMMAND_ITEMS.length).toBeGreaterThanOrEqual(11);
    expect(filterSlashItems('').length).toBe(SLASH_COMMAND_ITEMS.length);

    const mermaidMatches = filterSlashItems('mer');
    expect(mermaidMatches.map((item) => item.id)).toContain('mermaid');

    const headingMatches = filterSlashItems('heading');
    expect(headingMatches.map((item) => item.id)).toEqual(['h1', 'h2', 'h3']);
  });

  it('opens on /, filters live, navigates with Arrow keys, and inserts Mermaid block on Enter', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const renderMermaid = vi.fn(async () => '<svg></svg>');

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: '',
      mermaidRenderer: renderMermaid,
    });

    typeIntoEditor(editor, '/');
    await waitMs(20);

    const menu = container.querySelector<HTMLElement>('.marknote-slash-menu');
    expect(menu).not.toBeNull();
    expect(menu?.dataset.show).toBe('true');

    typeIntoEditor(editor, 'mer');
    await waitMs(20);

    const visibleItems = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.marknote-slash-item'),
    );
    expect(visibleItems).toHaveLength(1);
    expect(visibleItems[0]?.dataset.commandId).toBe('mermaid');

    expect(sendEditorKey(editor, 'Enter')).toBe(true);
    await waitMs(20);

    expect(menu?.dataset.show).toBe('false');
    expect(editor.getMarkdown()).toContain('```mermaid');
    expect(editor.getMarkdown()).not.toContain('/mer');
  });

  it('supports Escape and Backspace closing and ArrowDown/click block insertions', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: '',
      mermaidRenderer: async () => '<svg></svg>',
    });

    typeIntoEditor(editor, '/');
    await waitMs(20);

    const menu = container.querySelector<HTMLElement>('.marknote-slash-menu')!;
    expect(menu.dataset.show).toBe('true');

    // Escape closes the menu without deleting '/'
    expect(sendEditorKey(editor, 'Escape')).toBe(true);
    expect(menu.dataset.show).toBe('false');

    // Backspace past '/' removes '/' and keeps menu closed
    const view = editor.getView();
    const { from } = view.state.selection;
    view.dispatch(view.state.tr.delete(from - 1, from));
    await waitMs(20);
    expect(menu.dataset.show).toBe('false');

    // Type '/h' and ArrowDown to Heading 2, then Enter
    typeIntoEditor(editor, '/h');
    await waitMs(20);
    expect(menu.dataset.show).toBe('true');
    expect(sendEditorKey(editor, 'ArrowDown')).toBe(true);
    expect(sendEditorKey(editor, 'Enter')).toBe(true);
    typeIntoEditor(editor, 'Section Two');
    expect(editor.getMarkdown()).toContain('## Section Two');

    // Move to new paragraph and insert Task List via click
    const endPos = editor.getView().state.doc.content.size;
    const tr = editor.getView().state.tr;
    tr.insert(endPos, editor.getView().state.schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, endPos + 1));
    editor.getView().dispatch(tr);

    typeIntoEditor(editor, '/task');
    await waitMs(20);
    const taskBtn = container.querySelector<HTMLButtonElement>('[data-command-id="task"]');
    expect(taskBtn).not.toBeNull();
    taskBtn?.click();
    typeIntoEditor(editor, 'Verify checklist');
    expect(editor.getMarkdown()).toContain('- [ ] Verify checklist');
  });

  it('inserts table, blockquote, and divider via slash commands', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: '',
      mermaidRenderer: async () => '<svg></svg>',
    });

    typeIntoEditor(editor, '/table');
    await waitMs(20);
    expect(sendEditorKey(editor, 'Enter')).toBe(true);
    expect(editor.getMarkdown()).toContain('| :- | :- | :- |');

    const appendNewParagraph = (): void => {
      const view = editor!.getView();
      const endPos = view.state.doc.content.size;
      const tr = view.state.tr.insert(endPos, view.state.schema.nodes.paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, endPos + 1));
      view.dispatch(tr);
    };

    appendNewParagraph();
    typeIntoEditor(editor, '/quote');
    await waitMs(20);
    expect(sendEditorKey(editor, 'Enter')).toBe(true);
    typeIntoEditor(editor, 'Pinned callout');
    expect(editor.getMarkdown()).toContain('> Pinned callout');

    appendNewParagraph();
    typeIntoEditor(editor, '/divider');
    await waitMs(20);
    expect(sendEditorKey(editor, 'Enter')).toBe(true);
    expect(editor.getMarkdown()).toContain('---');
  });
});
