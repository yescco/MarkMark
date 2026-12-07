// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from '../src/editor/setup';

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe('mermaidNode', () => {
  let editor: MarkNoteEditorHandle | null = null;

  afterEach(async () => {
    if (editor) {
      await editor.destroy();
      editor = null;
    }
    document.body.innerHTML = '';
  });

  it('renders mermaid fenced code block as inline SVG lazily', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const renderMermaid = vi.fn(async (id: string, code: string) => {
      return `<svg data-testid="mermaid-svg" id="${id}"><text>${code}</text></svg>`;
    });

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: [
        '# Architecture',
        '',
        '```mermaid',
        'flowchart LR',
        '  A --> B',
        '```',
        '',
        '```ts',
        'const x = 1;',
        '```',
      ].join('\n'),
      mermaidRenderer: renderMermaid,
    });

    await waitMs(20);

    expect(renderMermaid).toHaveBeenCalledTimes(1);
    expect(renderMermaid.mock.calls[0]?.[1]).toBe('flowchart LR\n  A --> B');

    const mermaidBlock = container.querySelector<HTMLElement>('.marknote-mermaid-block');
    expect(mermaidBlock).not.toBeNull();
    expect(mermaidBlock?.querySelector('svg[data-testid="mermaid-svg"]')).not.toBeNull();

    // Non-mermaid code blocks stay regular <pre><code> blocks
    const regularPre = container.querySelector('pre code');
    expect(regularPre?.textContent).toBe('const x = 1;');
  });

  it('allows clicking to edit Mermaid source when unlocked and re-renders on blur or Escape', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const onChange = vi.fn();

    const renderMermaid = vi.fn(async (_id: string, code: string) => {
      return `<svg data-code="${code.replace(/"/g, '&quot;')}"></svg>`;
    });

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: '```mermaid\ngraph TD\n  A --> B\n```',
      onChange,
      mermaidRenderer: renderMermaid,
    });

    await waitMs(20);

    const preview = container.querySelector<HTMLElement>('.marknote-mermaid-preview')!;
    const textarea = container.querySelector<HTMLTextAreaElement>('.marknote-mermaid-editor')!;

    expect(textarea.hidden).toBe(true);
    preview.click();

    expect(textarea.hidden).toBe(false);
    expect(textarea.value).toBe('graph TD\n  A --> B');

    textarea.value = 'graph TD\n  A --> C';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    await waitMs(250);

    expect(textarea.hidden).toBe(true);
    expect(editor.getMarkdown()).toContain('A --> C');
    expect(onChange).toHaveBeenCalled();
    expect(renderMermaid).toHaveBeenLastCalledWith(expect.any(String), 'graph TD\n  A --> C');

    // Read-only lock prevents entering edit mode
    editor.setReadOnly(true);
    preview.click();
    expect(textarea.hidden).toBe(true);
  });

  it('shows non-crashing inline error on invalid Mermaid syntax without corrupting Markdown', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const renderMermaid = vi.fn(async () => {
      throw new Error('Syntax error in text');
    });

    const source = '```mermaid\ninvalid >>> syntax\n```';
    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: source,
      mermaidRenderer: renderMermaid,
    });

    await waitMs(20);

    const block = container.querySelector<HTMLElement>('.marknote-mermaid-block');
    const errorEl = container.querySelector<HTMLElement>('.marknote-mermaid-error');

    expect(block?.dataset.mermaidState).toBe('error');
    expect(errorEl?.hidden).toBe(false);
    expect(errorEl?.textContent).toContain('Syntax error in text');
    expect(editor.getMarkdown()).toContain('invalid >>> syntax');
  });
});
