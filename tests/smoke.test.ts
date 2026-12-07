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
});
