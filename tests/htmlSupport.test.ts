// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sanitizeStyle } from '../src/editor/htmlSanitizer';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from '../src/editor/setup';

describe('HTML tag rendering support', () => {
  let handle: MarkNoteEditorHandle | null = null;

  afterEach(async () => {
    if (handle) {
      await handle.destroy();
      handle = null;
    }
    document.body.innerHTML = '';
  });

  it('renders linked HTML badge images and standalone table HTML images without raw tag text', async () => {
    const md = [
      '<a href="https://trendshift.io/repositories/25200" target="_blank"><img src="https://trendshift.io/api/badge/repositories/25200" alt="Trendshift" style="width: 250px; height: 55px;" width="250" height="55"/></a>',
      '',
      '| Avatar | Name |',
      '| --- | --- |',
      '| <img src="https://github.com/addyosmani.png?size=120" width="60" height="60" alt="Addy Osmani"> | **Addy Osmani** |',
    ].join('\n');

    const container = document.createElement('div');
    document.body.appendChild(container);
    handle = await createMarkNoteEditor({ root: container, initialMarkdown: md });

    expect(container.querySelectorAll('span[data-type="html"]')).toHaveLength(0);

    const badgeLink = container.querySelector<HTMLAnchorElement>(
      'a[href="https://trendshift.io/repositories/25200"]',
    );
    expect(badgeLink).not.toBeNull();
    expect(badgeLink?.getAttribute('target')).toBe('_blank');
    expect(badgeLink?.getAttribute('rel')).toContain('noopener');

    const badgeImg = badgeLink?.querySelector<HTMLImageElement>('img');
    expect(badgeImg).not.toBeNull();
    expect(badgeImg?.getAttribute('src')).toBe('https://trendshift.io/api/badge/repositories/25200');
    expect(badgeImg?.getAttribute('width')).toBe('250');
    expect(badgeImg?.getAttribute('height')).toBe('55');

    const tableImg = container.querySelector<HTMLImageElement>('td img:not(.ProseMirror-separator)');
    expect(tableImg).not.toBeNull();
    expect(tableImg?.getAttribute('src')).toBe('https://github.com/addyosmani.png?size=120');
    expect(tableImg?.getAttribute('width')).toBe('60');
    expect(tableImg?.getAttribute('height')).toBe('60');
    expect(tableImg?.getAttribute('alt')).toBe('Addy Osmani');

    const roundTripped = handle.getMarkdown();
    expect(roundTripped).toContain('<a href="https://trendshift.io/repositories/25200"');
    expect(roundTripped).toContain('<img src="https://github.com/addyosmani.png?size=120"');
  });

  it('renders multi-block and single-block details/summary elements with Markdown inside', async () => {
    const md = [
      '<details>',
      '<summary><b>Claude Code (recommended)</b></summary>',
      '',
      '**Marketplace install:**',
      '',
      '```bash',
      'npx skills add addyosmani/agent-skills',
      '```',
      '',
      '> **Tip:** Use HTTPS if SSH fails.',
      '',
      '</details>',
      '',
      '<details>',
      '  <summary><b>Kiro IDE & CLI </b></summary>',
      '  Skills for Kiro reside under ".kiro/skills/". See https://kiro.dev/docs/skills/',
      '</details>',
    ].join('\n');

    const container = document.createElement('div');
    document.body.appendChild(container);
    handle = await createMarkNoteEditor({ root: container, initialMarkdown: md });

    const detailsEls = container.querySelectorAll<HTMLDetailsElement>('details');
    expect(detailsEls).toHaveLength(2);

    const firstSummary = detailsEls[0]?.querySelector('summary');
    expect(firstSummary?.textContent).toContain('Claude Code (recommended)');
    expect(firstSummary?.querySelector('b')?.textContent).toBe('Claude Code (recommended)');
    expect(detailsEls[0]?.querySelector('pre code')?.textContent).toContain(
      'npx skills add addyosmani/agent-skills',
    );
    expect(detailsEls[0]?.querySelector('blockquote')).not.toBeNull();

    const secondSummary = detailsEls[1]?.querySelector('summary');
    expect(secondSummary?.querySelector('b')?.textContent).toBe('Kiro IDE & CLI ');
    expect(detailsEls[1]?.querySelector('a[href="https://kiro.dev/docs/skills/"]')).not.toBeNull();

    const roundTripped = handle.getMarkdown();
    expect(roundTripped).toContain('<details>');
    expect(roundTripped).toContain('<summary><b>Claude Code (recommended)</b></summary>');
    expect(roundTripped).toContain('<summary><b>Kiro IDE & CLI </b></summary>');
    expect(roundTripped).toContain('</details>');
  });

  it('renders common inline HTML tags, block alignment containers, and hides HTML comments', async () => {
    const md = [
      '<!-- hidden comment -->',
      '',
      '<div align="center">',
      '',
      'Press <kbd>Ctrl</kbd>+<kbd>S</kbd> for **save**.<br/>Line 2 with <u>underline</u> and H<sub>2</sub>O.',
      '',
      '</div>',
    ].join('\n');

    const container = document.createElement('div');
    document.body.appendChild(container);
    handle = await createMarkNoteEditor({ root: container, initialMarkdown: md });

    expect(container.textContent).not.toContain('hidden comment');
    expect(container.querySelector('[data-align="center"], div[align="center"]')).not.toBeNull();
    expect(container.querySelectorAll('kbd')).toHaveLength(2);
    expect(container.querySelector('u')?.textContent).toBe('underline');
    expect(container.querySelector('sub')?.textContent).toBe('2');
    expect(container.querySelector('br')).not.toBeNull();

    const roundTripped = handle.getMarkdown();
    expect(roundTripped).toContain('<!-- hidden comment -->');
    expect(roundTripped).toContain('<div align="center">');
    expect(roundTripped).toContain('</div>');
    expect(roundTripped).toContain('<kbd>Ctrl</kbd>');
  });

  it('sanitizes dangerous HTML tags, event handlers, and javascript URLs', async () => {
    const md = [
      '<script>window.__xss = true;</script>',
      '',
      'Bad <a href="javascript:alert(1)" onclick="alert(1)">link</a> and <img src="x" onerror="alert(1)">.',
    ].join('\n');

    const container = document.createElement('div');
    document.body.appendChild(container);
    handle = await createMarkNoteEditor({ root: container, initialMarkdown: md });

    expect(container.querySelector('script')).toBeNull();
    const badLink = container.querySelector('a');
    if (badLink) {
      expect(badLink.getAttribute('href')).toBeNull();
      expect(badLink.getAttribute('onclick')).toBeNull();
    }
    const img = container.querySelector('img:not(.ProseMirror-separator)');
    expect(img?.getAttribute('onerror')).toBeNull();
  });

  it('supports nested inline HTML tags and details open attribute', async () => {
    const md = [
      '<details open>',
      '<summary><b><i>Nested</i> Summary</b></summary>',
      '',
      '<b><i>BoldItalic</i></b> and <a href="https://example.com">**MarkdownBold**</a>.',
      '',
      '</details>',
    ].join('\n');

    const container = document.createElement('div');
    document.body.appendChild(container);
    handle = await createMarkNoteEditor({ root: container, initialMarkdown: md });

    const details = container.querySelector<HTMLDetailsElement>('details');
    expect(details?.open).toBe(true);
    expect(details?.querySelector('summary b i')?.textContent).toBe('Nested');
    expect(details?.querySelector('.marknote-details-content b i')?.textContent).toBe('BoldItalic');
    expect(details?.querySelector('a[href="https://example.com"] strong')?.textContent).toBe(
      'MarkdownBold',
    );
  });

  it('toggles details without triggering onChange and handles CRLF, quoted attrs, and style escapes', async () => {
    const crlfDoc = [
      '<details>',
      '  <summary><b>Windows CRLF</b></summary>',
      '  Line one',
      '  Line two',
      '</details>',
      '',
      '<a href="https://example.com">![pic "quoted"](https://example.com/a.png)</a>',
    ].join('\r\n');

    const onChange = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    handle = await createMarkNoteEditor({
      root: container,
      initialMarkdown: crlfDoc,
      onChange,
    });

    const details = container.querySelector<HTMLDetailsElement>('details');
    const summary = details?.querySelector('summary');
    expect(details?.open).toBe(false);
    summary?.click();
    expect(details?.open).toBe(true);
    expect(onChange).not.toHaveBeenCalled();

    const img = container.querySelector<HTMLImageElement>('a img');
    expect(img?.getAttribute('alt')).toBe('pic "quoted"');
    expect(handle.getMarkdown()).not.toContain('\r');

    expect(sanitizeStyle('width: 250px; height: 55px; background: url(javascript:alert(1));')).toBe(
      'width: 250px; height: 55px;',
    );
    expect(sanitizeStyle('width: 100px\\2f; height: /*x*/ 10px;')).toBeNull();
  });
});
