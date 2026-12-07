import { commandsCtx, type Editor } from '@milkdown/core';
import {
  addColAfterCommand,
  addColBeforeCommand,
  addRowAfterCommand,
  addRowBeforeCommand,
} from '@milkdown/preset-gfm';
import { findParentNode } from '@milkdown/prose';
import { Plugin, PluginKey, type EditorState } from '@milkdown/prose/state';
import {
  deleteColumn,
  deleteRow,
  deleteTable,
  isInTable,
  selectedRect,
} from '@milkdown/prose/tables';
import type { EditorView } from '@milkdown/prose/view';
import { $prose, type $Prose } from '@milkdown/utils';

type MilkdownCtx = Parameters<Parameters<Editor['config']>[0]>[0];

export type TableActionId =
  | 'addRowBefore'
  | 'addRowAfter'
  | 'deleteRow'
  | 'addColBefore'
  | 'addColAfter'
  | 'deleteCol'
  | 'deleteTable';

export interface TableActionState {
  rows: number;
  cols: number;
  canAddRowBefore: boolean;
  canAddRowAfter: boolean;
  canDeleteRow: boolean;
  canAddColBefore: boolean;
  canAddColAfter: boolean;
  canDeleteCol: boolean;
  canDeleteTable: boolean;
}

interface TableButtonDescriptor {
  action: TableActionId;
  label: string;
  title: string;
  danger?: boolean;
  canRun: (state: TableActionState) => boolean;
}

const TABLE_BUTTONS: TableButtonDescriptor[] = [
  {
    action: 'addRowBefore',
    label: '+ Row ↑',
    title: 'Add row above',
    canRun: (s) => s.canAddRowBefore,
  },
  {
    action: 'addRowAfter',
    label: '+ Row ↓',
    title: 'Add row below',
    canRun: (s) => s.canAddRowAfter,
  },
  {
    action: 'deleteRow',
    label: '− Row',
    title: 'Delete current row',
    danger: true,
    canRun: (s) => s.canDeleteRow,
  },
  {
    action: 'addColBefore',
    label: '+ Col ←',
    title: 'Add column left',
    canRun: (s) => s.canAddColBefore,
  },
  {
    action: 'addColAfter',
    label: '+ Col →',
    title: 'Add column right',
    canRun: (s) => s.canAddColAfter,
  },
  {
    action: 'deleteCol',
    label: '− Col',
    title: 'Delete current column',
    danger: true,
    canRun: (s) => s.canDeleteCol,
  },
  {
    action: 'deleteTable',
    label: '× Table',
    title: 'Delete table',
    danger: true,
    canRun: (s) => s.canDeleteTable,
  },
];

const TABLE_CONTROLS_PLUGIN_KEY = new PluginKey('MARKNOTE_TABLE_CONTROLS');

export function getTableActionState(state: EditorState): TableActionState | null {
  if (!isInTable(state)) {
    return null;
  }

  let rect;
  try {
    rect = selectedRect(state);
  } catch {
    return null;
  }

  const rows = rect.map.height;
  const cols = rect.map.width;
  const selectedRows = Math.max(1, rect.bottom - rect.top);
  const selectedCols = Math.max(1, rect.right - rect.left);

  return {
    rows,
    cols,
    canAddRowBefore: rect.top > 0,
    canAddRowAfter: true,
    canDeleteRow: rect.top > 0 && rows - selectedRows >= 2,
    canAddColBefore: true,
    canAddColAfter: true,
    canDeleteCol: cols > 1 && cols - selectedCols >= 1,
    canDeleteTable: true,
  };
}

export function executeTableAction(
  ctx: MilkdownCtx,
  view: EditorView,
  action: TableActionId,
): boolean {
  if (!view.editable) {
    return false;
  }
  const actionState = getTableActionState(view.state);
  if (!actionState) {
    return false;
  }

  const commands = ctx.get(commandsCtx);

  switch (action) {
    case 'addRowBefore':
      return actionState.canAddRowBefore
        ? commands.call(addRowBeforeCommand.key)
        : false;
    case 'addRowAfter':
      return actionState.canAddRowAfter
        ? commands.call(addRowAfterCommand.key)
        : false;
    case 'deleteRow':
      return actionState.canDeleteRow
        ? deleteRow(view.state, view.dispatch)
        : false;
    case 'addColBefore':
      return actionState.canAddColBefore
        ? commands.call(addColBeforeCommand.key)
        : false;
    case 'addColAfter':
      return actionState.canAddColAfter
        ? commands.call(addColAfterCommand.key)
        : false;
    case 'deleteCol':
      return actionState.canDeleteCol
        ? deleteColumn(view.state, view.dispatch)
        : false;
    case 'deleteTable':
      return actionState.canDeleteTable
        ? deleteTable(view.state, view.dispatch)
        : false;
  }
}

export function createTableControlsPlugin(): $Prose {
  return $prose((ctx) => {
    return new Plugin({
      key: TABLE_CONTROLS_PLUGIN_KEY,
      view: (editorView) => {
        let currentView = editorView;
        let mounted = false;

        const toolbar = document.createElement('div');
        toolbar.className = 'marknote-table-toolbar';
        toolbar.dataset.show = 'false';
        toolbar.setAttribute('role', 'toolbar');
        toolbar.setAttribute('aria-label', 'Table row and column actions');

        const buttons = new Map<TableActionId, HTMLButtonElement>();

        TABLE_BUTTONS.forEach((desc, idx) => {
          if (idx === 3 || idx === 6) {
            const sep = document.createElement('span');
            sep.className = 'marknote-table-toolbar-sep';
            sep.setAttribute('aria-hidden', 'true');
            toolbar.appendChild(sep);
          }

          const button = document.createElement('button');
          button.type = 'button';
          button.className = desc.danger
            ? 'marknote-table-btn marknote-table-btn--danger'
            : 'marknote-table-btn';
          button.dataset.tableAction = desc.action;
          button.textContent = desc.label;
          button.title = desc.title;
          button.setAttribute('aria-label', desc.title);

          button.addEventListener('mousedown', (event) => {
            // Keep ProseMirror table cell selection & focus intact
            event.preventDefault();
          });

          button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (executeTableAction(ctx, currentView, desc.action)) {
              currentView.focus();
              syncToolbar(currentView);
            }
          });

          buttons.set(desc.action, button);
          toolbar.appendChild(button);
        });

        const ensureMounted = (view: EditorView): HTMLElement | null => {
          const host = view.dom.parentElement;
          if (!host) {
            return null;
          }
          if (!mounted || toolbar.parentElement !== host) {
            host.appendChild(toolbar);
            mounted = true;
          }
          return host;
        };

        const positionToolbar = (view: EditorView, host: HTMLElement): void => {
          const tableMatch = findParentNode((node) => node.type.name === 'table')(
            view.state.selection,
          );
          if (!tableMatch) {
            return;
          }
          const tableDom = view.nodeDOM(tableMatch.pos);
          if (!(tableDom instanceof HTMLElement)) {
            return;
          }

          const refEl = (toolbar.offsetParent as HTMLElement | null) ?? host;
          const refRect = refEl.getBoundingClientRect();
          const tableRect = tableDom.getBoundingClientRect();
          const toolbarHeight = toolbar.offsetHeight || 26;
          const top = tableRect.top - refRect.top - toolbarHeight - 6;
          const left = Math.max(0, tableRect.left - refRect.left);

          toolbar.style.top = `${top}px`;
          toolbar.style.left = `${left}px`;
        };

        const syncToolbar = (view: EditorView): void => {
          const host = ensureMounted(view);
          if (!host || host.hidden || !view.editable) {
            toolbar.dataset.show = 'false';
            return;
          }

          const actionState = getTableActionState(view.state);
          if (!actionState) {
            toolbar.dataset.show = 'false';
            return;
          }

          for (const desc of TABLE_BUTTONS) {
            const btn = buttons.get(desc.action);
            if (btn) {
              btn.disabled = !desc.canRun(actionState);
            }
          }

          toolbar.dataset.show = 'true';
          positionToolbar(view, host);
        };

        syncToolbar(editorView);

        return {
          update: (view: EditorView): void => {
            currentView = view;
            syncToolbar(view);
          },
          destroy: (): void => {
            toolbar.remove();
          },
        };
      },
    });
  });
}
