import { describe, expect, it } from 'vitest';
import { getAppTitle } from '../src/main';

describe('MarkNote bootstrap', () => {
  it('formats window title with optional document name', () => {
    expect(getAppTitle()).toBe('MarkNote');
    expect(getAppTitle('  ')).toBe('MarkNote');
    expect(getAppTitle('requirements.md')).toBe('requirements.md - MarkNote');
  });
});
