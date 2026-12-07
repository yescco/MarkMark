// @vitest-environment jsdom
import { TextSelection } from '@milkdown/prose/state';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from '../src/editor/setup';
import { getTableActionState } from '../src/editor/tableControls';

const SAMPLE_TABLE_MD = [
  'Intro paragraph',
  '',
  '| Name | Role |',
  '| --- | --- |',
  '| Alice | Dev |',
  '| Bob | QA |',
].join('\n');

function placeCursorInText(editor: MarkNoteEditorHandle, needle: string): void {
  const view = editor.getView();
  view.focus();
  let targetPos: number | null = null;
  view.state.doc.descendants((node, pos) => {
    if (targetPos !== null || !node.isText || !node.text) {
      return;
    }
    const idx = node.text.indexOf(needle);
    if (idx !== -1) {
      targetPos = pos + idx + 1;
    }
  });
  if (targetPos === null) {
    throw new Error(`Could not find text "${needle}" in document`);
  }
  const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, targetPos));
  view.dispatch(tr);
}

describe('tableControls', () => {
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

  it('shows table toolbar only inside editable table cells and updates boundary states', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: SAMPLE_TABLE_MD,
    });

    const toolbar = container.querySelector<HTMLElement>('.marknote-table-toolbar');
    expect(toolbar).not.toBeNull();
    expect(toolbar?.dataset.show).toBe('false');
    expect(getTableActionState(editor.getView().state)).toBeNull();

    // Cursor in header cell: cannot add row above or delete header row
    placeCursorInText(editor, 'Name');
    expect(toolbar?.dataset.show).toBe('true');
    const headerState = getTableActionState(editor.getView().state);
    expect(headerState).toMatchObject({
      rows: 3,
      cols: 2,
      canAddRowBefore: false,
      canAddRowAfter: true,
      canDeleteRow: false,
      canAddColBefore: true,
      canAddColAfter: true,
      canDeleteCol: true,
      canDeleteTable: true,
    });

    // Cursor in body cell: row add above and delete row are enabled
    placeCursorInText(editor, 'Alice');
    const bodyState = getTableActionState(editor.getView().state);
    expect(bodyState).toMatchObject({
      rows: 3,
      cols: 2,
      canAddRowBefore: true,
      canAddRowAfter: true,
      canDeleteRow: true,
      canDeleteCol: true,
    });

    // Leaving table hides toolbar
    placeCursorInText(editor, 'Intro paragraph');
    expect(toolbar?.dataset.show).toBe('false');

    // Read-only lock hides toolbar even inside table
    placeCursorInText(editor, 'Alice');
    expect(toolbar?.dataset.show).toBe('true');
    editor.setReadOnly(true);
    expect(toolbar?.dataset.show).toBe('false');
  });

  it('adds and deletes rows and columns interactively via toolbar buttons', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: SAMPLE_TABLE_MD,
    });

    const btn = (action: string): HTMLButtonElement => {
      const el = container.querySelector<HTMLButtonElement>(
        `.marknote-table-btn[data-table-action="${action}"]`,
      );
      if (!el) {
        throw new Error(`Missing table button ${action}`);
      }
      return el;
    };

    placeCursorInText(editor, 'Alice');

    // Add row below Alice -> now 4 total rows (header + 3 body)
    btn('addRowAfter').click();
    expect(container.querySelectorAll('tr').length).toBe(4);
    expect(getTableActionState(editor.getView().state)?.rows).toBe(4);

    // Add row above Alice -> now 5 total rows
    placeCursorInText(editor, 'Alice');
    btn('addRowBefore').click();
    expect(container.querySelectorAll('tr').length).toBe(5);

    // Delete Bob's row -> back to 4 rows
    placeCursorInText(editor, 'Bob');
    btn('deleteRow').click();
    expect(container.querySelectorAll('tr').length).toBe(4);
    expect(editor.getMarkdown()).not.toContain('Bob');

    // Add column after Role -> now 3 columns
    placeCursorInText(editor, 'Role');
    btn('addColAfter').click();
    expect(container.querySelectorAll('th').length).toBe(3);

    // Add column before Name -> now 4 columns
    placeCursorInText(editor, 'Name');
    btn('addColBefore').click();
    expect(container.querySelectorAll('th').length).toBe(4);

    // Delete Role column -> 3 columns, Role removed
    placeCursorInText(editor, 'Role');
    btn('deleteCol').click();
    expect(container.querySelectorAll('th').length).toBe(3);
    expect(editor.getMarkdown()).not.toContain('Role');

    // Delete remaining table
    btn('deleteTable').click();
    expect(container.querySelector('table')).toBeNull();
    expect(editor.getMarkdown()).toContain('Intro paragraph');
  });

  it('disables deleting the final body row or final column to keep GFM schema valid', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: ['| Only |', '| --- |', '| Cell |'].join('\n'),
    });

    placeCursorInText(editor, 'Cell');

    const deleteRowBtn = container.querySelector<HTMLButtonElement>(
      '[data-table-action="deleteRow"]',
    )!;
    const deleteColBtn = container.querySelector<HTMLButtonElement>(
      '[data-table-action="deleteCol"]',
    )!;

    expect(deleteRowBtn.disabled).toBe(true);
    expect(deleteColBtn.disabled).toBe(true);
    expect(getTableActionState(editor.getView().state)).toMatchObject({
      rows: 2,
      cols: 1,
      canDeleteRow: false,
      canDeleteCol: false,
      canDeleteTable: true,
    });
  });

  it('positions toolbar strictly above the table top edge without overlapping the header row', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: ['| Col A | Col B |', '| --- | --- |', '| 1 | 2 |'].join('\n'),
    });

    const toolbar = container.querySelector<HTMLElement>('.marknote-table-toolbar')!;
    const tableEl = container.querySelector<HTMLElement>('table')!;
    const refEl = toolbar.parentElement!;

    // Simulate table positioned at the very top of its containing block (top === 40 for both)
    refEl.getBoundingClientRect = () =>
      ({ top: 40, left: 24, bottom: 300, right: 700, width: 676, height: 260 }) as DOMRect;
    tableEl.getBoundingClientRect = () =>
      ({ top: 40, left: 24, bottom: 140, right: 424, width: 400, height: 100 }) as DOMRect;
    Object.defineProperty(toolbar, 'offsetHeight', { configurable: true, value: 26 });

    placeCursorInText(editor, 'Col A');

    expect(toolbar.dataset.show).toBe('true');
    const topPx = Number.parseFloat(toolbar.style.top);
    // Toolbar bottom (topPx + 26) must stay strictly above table top (0 relative to host)
    expect(topPx + 26).toBeLessThanOrEqual(-4);
  });
});
