export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';

export interface AutoSaveOptions {
  delayMs?: number;
  initialContent: string;
  isReadOnly?: () => boolean;
  onSave: (content: string) => Promise<void>;
  onStatusChange?: (status: SaveStatus) => void;
}

export interface AutoSaveController {
  scheduleSave: (content: string) => void;
  flush: () => Promise<void>;
  getStatus: () => SaveStatus;
  dispose: () => void;
}

export function createAutoSaveController(options: AutoSaveOptions): AutoSaveController {
  const delayMs = options.delayMs ?? 350;
  let lastSavedContent = options.initialContent;
  let latestContent = options.initialContent;
  let status: SaveStatus = 'saved';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let disposed = false;

  const setStatus = (next: SaveStatus): void => {
    if (status === next) {
      return;
    }
    status = next;
    options.onStatusChange?.(next);
  };

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const runFlushLoop = async (): Promise<void> => {
    while (!disposed && !options.isReadOnly?.() && latestContent !== lastSavedContent) {
      const targetContent = latestContent;
      setStatus('saving');
      try {
        await options.onSave(targetContent);
        lastSavedContent = targetContent;
      } catch (err) {
        setStatus('error');
        throw err;
      }
    }

    if (!disposed && latestContent === lastSavedContent) {
      setStatus('saved');
    }
  };

  const flush = async (): Promise<void> => {
    clearTimer();
    if (disposed || options.isReadOnly?.()) {
      return;
    }
    if (inFlight) {
      await inFlight;
      if (latestContent === lastSavedContent || options.isReadOnly?.() || disposed) {
        return;
      }
    }
    if (latestContent === lastSavedContent) {
      setStatus('saved');
      return;
    }

    const currentRun = runFlushLoop().finally(() => {
      if (inFlight === currentRun) {
        inFlight = null;
      }
    });
    inFlight = currentRun;
    await currentRun;
  };

  const scheduleSave = (content: string): void => {
    if (disposed || options.isReadOnly?.()) {
      return;
    }
    latestContent = content;
    if (latestContent === lastSavedContent && !inFlight) {
      clearTimer();
      setStatus('saved');
      return;
    }
    setStatus('dirty');
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void flush().catch(() => undefined);
    }, delayMs);
  };

  return {
    scheduleSave,
    flush,
    getStatus: (): SaveStatus => status,
    dispose: (): void => {
      disposed = true;
      clearTimer();
    },
  };
}
