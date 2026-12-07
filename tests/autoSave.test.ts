import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutoSaveController, type SaveStatus } from '../src/persistence/autoSave';

describe('createAutoSaveController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces saves and skips redundant writes for unchanged content', async () => {
    const onSave = vi.fn(async () => undefined);
    const statuses: SaveStatus[] = [];

    const controller = createAutoSaveController({
      delayMs: 350,
      initialContent: 'hello',
      onSave,
      onStatusChange: (s) => statuses.push(s),
    });

    controller.scheduleSave('hello');
    await vi.advanceTimersByTimeAsync(500);
    expect(onSave).not.toHaveBeenCalled();

    controller.scheduleSave('hello world');
    expect(statuses).toContain('dirty');
    await vi.advanceTimersByTimeAsync(349);
    expect(onSave).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('hello world');
    expect(statuses.at(-1)).toBe('saved');

    controller.dispose();
  });

  it('flushes immediately on blur/close and respects readOnly', async () => {
    const onSave = vi.fn(async () => undefined);
    let readOnly = false;

    const controller = createAutoSaveController({
      delayMs: 400,
      initialContent: 'init',
      isReadOnly: () => readOnly,
      onSave,
    });

    controller.scheduleSave('edited');
    await controller.flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('edited');

    readOnly = true;
    controller.scheduleSave('blocked edit');
    await controller.flush();
    expect(onSave).toHaveBeenCalledTimes(1);

    controller.dispose();
  });

  it('serializes overlapping saves and preserves latest edit after an active save', async () => {
    let releaseFirstSave: (() => void) | undefined;
    const savedValues: string[] = [];

    const onSave = vi.fn(
      (content: string) =>
        new Promise<void>((resolve) => {
          savedValues.push(content);
          if (savedValues.length === 1) {
            releaseFirstSave = resolve;
          } else {
            resolve();
          }
        }),
    );

    const controller = createAutoSaveController({
      delayMs: 100,
      initialContent: 'v0',
      onSave,
    });

    controller.scheduleSave('v1');
    const firstFlush = controller.flush();

    controller.scheduleSave('v2');
    const secondFlush = controller.flush();

    if (releaseFirstSave) {
      releaseFirstSave();
    }
    await Promise.all([firstFlush, secondFlush]);

    expect(savedValues).toEqual(['v1', 'v2']);
    controller.dispose();
  });
});
