import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getAppTitle,
  getFileBasename,
  installContextMenuBlocker,
  parseWindowLaunchParams,
} from '../src/main';

describe('MarkMark bootstrap', () => {
  it('formats window title with optional document name', () => {
    expect(getAppTitle()).toBe('MarkMark');
    expect(getAppTitle('  ')).toBe('MarkMark');
    expect(getAppTitle('requirements.md')).toBe('requirements.md - MarkMark');
  });

  it('parses file and scratchpad window launch parameters', () => {
    expect(parseWindowLaunchParams('')).toEqual({
      mode: 'scratchpad',
      scratchpadId: 'default',
    });
    expect(parseWindowLaunchParams('?mode=scratchpad&id=s-100-1')).toEqual({
      mode: 'scratchpad',
      scratchpadId: 's-100-1',
    });
    expect(parseWindowLaunchParams('?mode=file&path=D%3A%5Cnotes%5Cspec.md')).toEqual({
      mode: 'file',
      filePath: 'D:\\notes\\spec.md',
      scratchpadId: 'default',
    });
    expect(getFileBasename('D:\\notes\\spec.md')).toBe('spec.md');
  });

  it('blocks default right-click contextmenu events and cleans up on dispose', () => {
    const target = new EventTarget();
    const dispose = installContextMenuBlocker(target);

    const blockedEvent = new Event('contextmenu', { cancelable: true });
    const notCanceled = target.dispatchEvent(blockedEvent);
    expect(notCanceled).toBe(false);
    expect(blockedEvent.defaultPrevented).toBe(true);

    dispose();
    const afterDisposeEvent = new Event('contextmenu', { cancelable: true });
    expect(target.dispatchEvent(afterDisposeEvent)).toBe(true);
    expect(afterDisposeEvent.defaultPrevented).toBe(false);
  });

  it('keeps editor min-height within scroll container viewport without empty-doc overflow', () => {
    const editorCss = readFileSync(resolve(process.cwd(), 'src/styles/editor.css'), 'utf8');

    const scrollBlock = /\.marknote-editor-scroll\s*\{([^}]*)\}/.exec(editorCss)?.[1];
    expect(scrollBlock).toBeDefined();
    const paddingMatch = /padding:\s*(\d+)px\s+\d+px\s+(\d+)px\s*;/.exec(scrollBlock!);
    expect(paddingMatch).not.toBeNull();
    const verticalPadding = Number(paddingMatch![1]) + Number(paddingMatch![2]);

    for (const selector of ['.marknote-prosemirror', '.marknote-source-editor']) {
      const escaped = selector.replace('.', '\\.');
      const block = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(editorCss)?.[1];
      expect(block).toBeDefined();
      const minHeightMatch =
        /min-height:\s*calc\(\s*100vh\s*-\s*var\(--mn-titlebar-height(?:\s*,\s*\d+px)?\)\s*-\s*(\d+)px\s*\)\s*;/.exec(
          block!,
        );
      expect(minHeightMatch).not.toBeNull();
      expect(Number(minHeightMatch![1])).toBeGreaterThanOrEqual(verticalPadding);
    }
  });
});
