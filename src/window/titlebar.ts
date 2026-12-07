import type { SaveStatus } from '../persistence/autoSave';

export const TITLEBAR_HEIGHT_PX = 34;

export type UpdatePhase = 'idle' | 'available' | 'downloading';

export interface UpdateStatus {
  status: UpdatePhase;
  version?: string | null;
}

export interface TitlebarState {
  title: string;
  subtitle?: string;
  pinned: boolean;
  readOnly: boolean;
  sourceMode: boolean;
  saveStatus: SaveStatus;
  updateStatus: UpdateStatus;
}

export interface TitlebarControllerOptions {
  container: HTMLElement;
  title: string;
  subtitle?: string;
  initialPinned?: boolean;
  initialReadOnly?: boolean;
  initialSourceMode?: boolean;
  initialSaveStatus?: SaveStatus;
  initialUpdateStatus?: UpdateStatus;
  onPinChange?: (pinned: boolean) => void | Promise<void>;
  onReadOnlyChange?: (readOnly: boolean) => void;
  onSourceModeChange?: (sourceMode: boolean) => void | Promise<void>;
  onUpdateClick?: () => void | Promise<void>;
  onMinimize?: () => void | Promise<void>;
  onClose?: () => void | Promise<void>;
}

export interface TitlebarController {
  getState: () => TitlebarState;
  setTitle: (title: string, subtitle?: string) => void;
  setSaveStatus: (status: SaveStatus) => void;
  setUpdateStatus: (updateStatus: UpdateStatus) => void;
  setPinned: (pinned: boolean) => Promise<void>;
  togglePin: () => Promise<boolean>;
  setReadOnly: (readOnly: boolean) => void;
  toggleReadOnly: () => boolean;
  setSourceMode: (sourceMode: boolean) => Promise<void>;
  toggleSourceMode: () => Promise<boolean>;
  handleKeyDown: (
    event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'key' | 'preventDefault'>,
  ) => boolean;
  destroy: () => void;
}

const SAVE_STATUS_LABELS: Record<SaveStatus, string> = {
  saved: 'Saved',
  dirty: 'Unsaved changes',
  saving: 'Saving...',
  error: 'Auto-save failed',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(paths: Array<{ d: string; fill?: boolean }>): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'marknote-titlebar-icon');

  for (const item of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', item.d);
    if (item.fill) {
      path.setAttribute('fill', 'currentColor');
    } else {
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.4');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
    }
    svg.appendChild(path);
  }

  return svg;
}

function setButtonIcon(button: HTMLButtonElement, paths: Array<{ d: string; fill?: boolean }>): void {
  button.replaceChildren(createSvgIcon(paths));
}

function createTitlebarButton(
  action: string,
  ariaLabel: string,
  options?: { title?: string; paths?: Array<{ d: string; fill?: boolean }> },
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `marknote-titlebar-btn marknote-titlebar-btn--${action}`;
  button.dataset.action = action;
  button.setAttribute('aria-label', ariaLabel);
  if (options?.title) {
    button.title = options.title;
  }
  if (options?.paths) {
    setButtonIcon(button, options.paths);
  }
  return button;
}

function getPinIconPaths(pinned: boolean): Array<{ d: string; fill?: boolean }> {
  return [
    {
      d: 'M9.8 2.2L13.8 6.2L12.6 7.4L11.7 6.8L9.2 9.3L9.7 11.4L8.6 12.5L6.1 10L2.7 13.4L2.6 13.3L6 9.9L3.5 7.4L4.6 6.3L6.7 6.8L9.2 4.3L8.6 3.4L9.8 2.2Z',
      fill: pinned,
    },
  ];
}

function getLockIconPaths(readOnly: boolean): Array<{ d: string; fill?: boolean }> {
  if (readOnly) {
    return [
      { d: 'M4.5 7.2V5.3a3.5 3.5 0 0 1 7 0v1.9' },
      { d: 'M3.5 7.2h9a1 1 0 0 1 1 1v4.6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V8.2a1 1 0 0 1 1-1Z' },
      { d: 'M8 9.8v1.4' },
    ];
  }
  return [
    { d: 'M4.5 7.2V5.3a3.5 3.5 0 0 1 6.7-1.4' },
    { d: 'M3.5 7.2h9a1 1 0 0 1 1 1v4.6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V8.2a1 1 0 0 1 1-1Z' },
  ];
}

export function isPinShortcut(
  event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'key'>,
): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === 'p'
  );
}

export function isSourceShortcut(
  event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'key'>,
): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    !event.altKey &&
    event.key === '/'
  );
}

function getSourceIconPaths(): Array<{ d: string; fill?: boolean }> {
  return [
    { d: 'M5.3 4.8L2.2 8l3.1 3.2' },
    { d: 'M10.7 4.8L13.8 8l-3.1 3.2' },
    { d: 'M9 3.6L7 12.4' },
  ];
}

function getUpdateIconPaths(): Array<{ d: string; fill?: boolean }> {
  return [
    { d: 'M8 2.8v6.8' },
    { d: 'M5.3 7L8 9.8 10.7 7' },
    { d: 'M3.5 12.6h9' },
  ];
}

function formatUpdateVersionLabel(version?: string | null): string {
  const trimmed = version?.trim();
  if (!trimmed) {
    return 'new version';
  }
  return trimmed.startsWith('v') || trimmed.startsWith('V') ? trimmed : `v${trimmed}`;
}

export function createTitlebarController(options: TitlebarControllerOptions): TitlebarController {
  let state: TitlebarState = {
    title: options.title.trim() || 'MarkMark',
    subtitle: options.subtitle?.trim() || undefined,
    pinned: options.initialPinned ?? false,
    readOnly: options.initialReadOnly ?? false,
    sourceMode: options.initialSourceMode ?? false,
    saveStatus: options.initialSaveStatus ?? 'saved',
    updateStatus: options.initialUpdateStatus
      ? {
          status: options.initialUpdateStatus.status,
          version: options.initialUpdateStatus.version ?? undefined,
        }
      : { status: 'idle' },
  };

  const header = document.createElement('header');
  header.className = 'marknote-titlebar';
  header.setAttribute('role', 'banner');

  const dragRegion = document.createElement('div');
  dragRegion.className = 'marknote-titlebar-drag';
  dragRegion.setAttribute('data-tauri-drag-region', '');

  const saveDot = document.createElement('span');
  saveDot.className = 'marknote-save-dot';
  saveDot.setAttribute('data-tauri-drag-region', '');
  saveDot.setAttribute('role', 'status');

  const titleEl = document.createElement('span');
  titleEl.className = 'marknote-titlebar-title';
  titleEl.setAttribute('data-tauri-drag-region', '');

  const readOnlyPill = document.createElement('span');
  readOnlyPill.className = 'marknote-titlebar-ro-pill';
  readOnlyPill.setAttribute('data-tauri-drag-region', '');
  readOnlyPill.textContent = 'Read-Only';

  dragRegion.append(saveDot, titleEl, readOnlyPill);

  const actions = document.createElement('div');
  actions.className = 'marknote-titlebar-actions';

  const updateButton = createTitlebarButton('update', 'Update available', {
    paths: getUpdateIconPaths(),
  });
  const sourceButton = createTitlebarButton('source', 'Toggle Markdown source view', {
    paths: getSourceIconPaths(),
  });
  const pinButton = createTitlebarButton('pin', 'Toggle always on top');
  const lockButton = createTitlebarButton('lock', 'Toggle read-only lock');

  const separator = document.createElement('span');
  separator.className = 'marknote-titlebar-sep';
  separator.setAttribute('aria-hidden', 'true');

  const minimizeButton = createTitlebarButton('minimize', 'Minimize window', {
    title: 'Minimize',
    paths: [{ d: 'M3.5 8.5h9' }],
  });
  const closeButton = createTitlebarButton('close', 'Close window', {
    title: 'Close',
    paths: [{ d: 'M4 4l8 8' }, { d: 'M12 4l-8 8' }],
  });

  actions.append(
    updateButton,
    sourceButton,
    pinButton,
    lockButton,
    separator,
    minimizeButton,
    closeButton,
  );
  header.append(dragRegion, actions);
  options.container.appendChild(header);

  const syncDom = (): void => {
    header.dataset.pinned = String(state.pinned);
    header.dataset.readonly = String(state.readOnly);
    header.dataset.source = String(state.sourceMode);

    titleEl.textContent = state.title;
    if (state.subtitle) {
      titleEl.title = state.subtitle;
    } else {
      titleEl.removeAttribute('title');
    }

    const statusLabel = SAVE_STATUS_LABELS[state.saveStatus];
    saveDot.dataset.status = state.saveStatus;
    saveDot.title = statusLabel;
    saveDot.setAttribute('aria-label', statusLabel);

    sourceButton.dataset.active = String(state.sourceMode);
    sourceButton.setAttribute('aria-pressed', String(state.sourceMode));
    sourceButton.title = state.sourceMode
      ? 'WYSIWYG mode (Ctrl+/)'
      : 'Source mode (Ctrl+/)';

    pinButton.dataset.active = String(state.pinned);
    pinButton.setAttribute('aria-pressed', String(state.pinned));
    pinButton.title = state.pinned ? 'Unpin (Ctrl+Shift+P)' : 'Pin on top (Ctrl+Shift+P)';
    setButtonIcon(pinButton, getPinIconPaths(state.pinned));

    lockButton.dataset.active = String(state.readOnly);
    lockButton.setAttribute('aria-pressed', String(state.readOnly));
    lockButton.title = state.readOnly ? 'Unlock editing' : 'Lock read-only';
    setButtonIcon(lockButton, getLockIconPaths(state.readOnly));
    readOnlyPill.hidden = !state.readOnly;

    const updatePhase = state.updateStatus.status;
    updateButton.hidden = updatePhase === 'idle';
    updateButton.disabled = updatePhase === 'downloading';
    updateButton.dataset.status = updatePhase;
    if (updatePhase === 'downloading') {
      updateButton.title = 'Downloading update...';
      updateButton.setAttribute('aria-label', 'Downloading update');
    } else if (updatePhase === 'available') {
      const versionLabel = formatUpdateVersionLabel(state.updateStatus.version);
      updateButton.title = `Update to ${versionLabel}`;
      updateButton.setAttribute('aria-label', `Update to ${versionLabel}`);
    } else {
      updateButton.removeAttribute('title');
      updateButton.setAttribute('aria-label', 'Update available');
    }
  };

  syncDom();

  const setTitle = (title: string, subtitle?: string): void => {
    state = {
      ...state,
      title: title.trim() || 'MarkMark',
      subtitle: subtitle?.trim() || undefined,
    };
    syncDom();
  };

  const setSaveStatus = (saveStatus: SaveStatus): void => {
    if (state.saveStatus === saveStatus) {
      return;
    }
    state = { ...state, saveStatus };
    syncDom();
  };

  const setUpdateStatus = (updateStatus: UpdateStatus): void => {
    const nextVersion = updateStatus.version?.trim() || undefined;
    if (
      state.updateStatus.status === updateStatus.status &&
      state.updateStatus.version === nextVersion
    ) {
      return;
    }
    state = {
      ...state,
      updateStatus: {
        status: updateStatus.status,
        version: nextVersion,
      },
    };
    syncDom();
  };

  const applyAsyncToggle = async (
    key: 'pinned' | 'sourceMode',
    nextValue: boolean,
    callback?: (value: boolean) => void | Promise<void>,
  ): Promise<void> => {
    if (state[key] === nextValue) {
      return;
    }
    const previous = state[key];
    state = { ...state, [key]: nextValue };
    syncDom();
    try {
      await callback?.(nextValue);
    } catch (err) {
      state = { ...state, [key]: previous };
      syncDom();
      throw err;
    }
  };

  const setPinned = (pinned: boolean): Promise<void> =>
    applyAsyncToggle('pinned', pinned, options.onPinChange);

  const togglePin = async (): Promise<boolean> => {
    const next = !state.pinned;
    await setPinned(next);
    return next;
  };

  const setReadOnly = (readOnly: boolean): void => {
    if (state.readOnly === readOnly) {
      return;
    }
    state = { ...state, readOnly };
    syncDom();
    options.onReadOnlyChange?.(readOnly);
  };

  const toggleReadOnly = (): boolean => {
    const next = !state.readOnly;
    setReadOnly(next);
    return next;
  };

  const setSourceMode = (sourceMode: boolean): Promise<void> =>
    applyAsyncToggle('sourceMode', sourceMode, options.onSourceModeChange);

  const toggleSourceMode = async (): Promise<boolean> => {
    const next = !state.sourceMode;
    await setSourceMode(next);
    return next;
  };

  const runLogged = (actionLabel: string, task: () => unknown): void => {
    try {
      void Promise.resolve(task()).catch((err) => {
        console.error(`Failed to ${actionLabel}:`, err);
      });
    } catch (err) {
      console.error(`Failed to ${actionLabel}:`, err);
    }
  };

  const handleUpdateClick = (): void => {
    if (state.updateStatus.status !== 'available') {
      return;
    }
    runLogged('install update', () => options.onUpdateClick?.());
  };

  const handleSourceClick = (): void => {
    runLogged('toggle source view', toggleSourceMode);
  };

  const handlePinClick = (): void => {
    runLogged('toggle always-on-top', togglePin);
  };

  const handleLockClick = (): void => {
    toggleReadOnly();
  };

  const handleMinimizeClick = (): void => {
    runLogged('minimize window', () => options.onMinimize?.());
  };

  const handleCloseClick = (): void => {
    runLogged('close window', () => options.onClose?.());
  };

  updateButton.addEventListener('click', handleUpdateClick);
  sourceButton.addEventListener('click', handleSourceClick);
  pinButton.addEventListener('click', handlePinClick);
  lockButton.addEventListener('click', handleLockClick);
  minimizeButton.addEventListener('click', handleMinimizeClick);
  closeButton.addEventListener('click', handleCloseClick);

  const handleKeyDown = (
    event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'key' | 'preventDefault'>,
  ): boolean => {
    if (isPinShortcut(event)) {
      event.preventDefault();
      runLogged('toggle always-on-top', togglePin);
      return true;
    }
    if (isSourceShortcut(event)) {
      event.preventDefault();
      runLogged('toggle source view', toggleSourceMode);
      return true;
    }
    return false;
  };

  const destroy = (): void => {
    updateButton.removeEventListener('click', handleUpdateClick);
    sourceButton.removeEventListener('click', handleSourceClick);
    pinButton.removeEventListener('click', handlePinClick);
    lockButton.removeEventListener('click', handleLockClick);
    minimizeButton.removeEventListener('click', handleMinimizeClick);
    closeButton.removeEventListener('click', handleCloseClick);
    header.remove();
  };

  return {
    getState: (): TitlebarState => ({
      ...state,
      updateStatus: { ...state.updateStatus },
    }),
    setTitle,
    setSaveStatus,
    setUpdateStatus,
    setPinned,
    togglePin,
    setReadOnly,
    toggleReadOnly,
    setSourceMode,
    toggleSourceMode,
    handleKeyDown,
    destroy,
  };
}
