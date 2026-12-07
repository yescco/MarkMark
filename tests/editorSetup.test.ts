// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from '../src/editor/setup';

const SAMPLE_DOC = [
  '# Requirement Spec',
  '',
  'Summary with **bold** and `inline` code.',
  '',
  '- [x] Done item',
  '- [ ] Open item',
  '',
  '| Field | Type |',
  '| --- | --- |',
  '| id | string |',
  '',
  '```mermaid',
  'flowchart LR',
  '  A[Start] --> B[End]',
  '```',
  '',
  '![diagram](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=)',
].join('\n');

describe('createMarkNoteEditor', () => {
  let handle: MarkNoteEditorHandle | null = null;

  afterEach(async () => {
    if (handle) {
      await handle.destroy();
      handle = null;
    }
    document.body.innerHTML = '';
  });

  it('renders GFM, Mermaid fence, and Base64 image inline and round-trips Markdown', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    handle = await createMarkNoteEditor({
      root: container,
      initialMarkdown: SAMPLE_DOC,
    });

    expect(container.querySelector('h1')?.textContent).toBe('Requirement Spec');
    expect(container.querySelector('table')).not.toBeNull();
    const checkboxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes.length).toBe(2);
    expect(checkboxes[0]?.checked).toBe(true);
    expect(checkboxes[1]?.checked).toBe(false);

    checkboxes[1]!.checked = true;
    checkboxes[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(handle.getMarkdown()).toContain('- [x] Open item');
    const img = container.querySelector('img[src]:not(.ProseMirror-separator)');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src') ?? '').toContain('data:image/png;base64,');

    const roundTripped = handle.getMarkdown();
    expect(roundTripped).toContain('# Requirement Spec');
    expect(roundTripped).toContain('- [x] Done item');
    expect(roundTripped).toContain('| Field | Type');
    expect(roundTripped).toContain('```mermaid');
    expect(roundTripped).toContain('A[Start] --> B[End]');
    expect(roundTripped).toContain('data:image/png;base64,iVBORw0KGgo');
  });

  it('supports setMarkdown without firing spurious onChange and toggles readOnly', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const onChange = vi.fn();

    handle = await createMarkNoteEditor({
      root: container,
      initialMarkdown: '# Initial',
      onChange,
    });

    await handle.setMarkdown('# Updated Title\n\nBody text');
    expect(handle.getMarkdown()).toContain('# Updated Title');
    expect(onChange).not.toHaveBeenCalled();

    expect(handle.isReadOnly()).toBe(false);
    handle.setReadOnly(true);
    expect(handle.isReadOnly()).toBe(true);
    expect(handle.getView().editable).toBe(false);

    handle.setReadOnly(false);
    expect(handle.isReadOnly()).toBe(false);
    expect(handle.getView().editable).toBe(true);
  });
});
