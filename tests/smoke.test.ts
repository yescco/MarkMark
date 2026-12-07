import { describe, expect, it } from 'vitest';
import { getAppTitle, getFileBasename, parseWindowLaunchParams } from '../src/main';

describe('MarkNote bootstrap', () => {
  it('formats window title with optional document name', () => {
    expect(getAppTitle()).toBe('MarkNote');
    expect(getAppTitle('  ')).toBe('MarkNote');
    expect(getAppTitle('requirements.md')).toBe('requirements.md - MarkNote');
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
});
