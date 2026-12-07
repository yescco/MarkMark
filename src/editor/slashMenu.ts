import { commandsCtx, type Editor } from '@milkdown/core';
import { SlashProvider, slashFactory } from '@milkdown/plugin-slash';
import {
  createCodeBlockCommand,
  insertHrCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
} from '@milkdown/preset-commonmark';
import { insertTableCommand } from '@milkdown/preset-gfm';
import { findParentNode } from '@milkdown/prose';
import type { EditorState } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';

export type SlashCommandId =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'code'
  | 'mermaid'
  | 'table'
  | 'quote'
  | 'divider';

export interface SlashCommandItem {
  id: SlashCommandId;
  label: string;
  hint: string;
  badge: string;
  keywords: string[];
}

export interface SlashQueryMatch {
  query: string;
  slashLength: number;
}

export const SLASH_COMMAND_ITEMS: SlashCommandItem[] = [
  {
    id: 'h1',
    label: 'Heading 1',
    hint: 'Large section title',
    badge: 'H1',
    keywords: ['h1', 'heading', 'title', 'header'],
  },
  {
    id: 'h2',
    label: 'Heading 2',
    hint: 'Medium section heading',
    badge: 'H2',
    keywords: ['h2', 'heading', 'subtitle'],
  },
  {
    id: 'h3',
    label: 'Heading 3',
    hint: 'Small subsection heading',
    badge: 'H3',
    keywords: ['h3', 'heading', 'subheading'],
  },
  {
    id: 'bullet',
    label: 'Bullet List',
    hint: 'Unordered list',
    badge: '•',
    keywords: ['bullet', 'ul', 'list', 'unordered'],
  },
  {
    id: 'ordered',
    label: 'Ordered List',
    hint: 'Numbered list',
    badge: '1.',
    keywords: ['ordered', 'ol', 'number', 'numbered', 'list'],
  },
  {
    id: 'task',
    label: 'Task List',
    hint: 'Checklist with checkboxes',
    badge: '[ ]',
    keywords: ['task', 'todo', 'checkbox', 'check', 'list'],
  },
  {
    id: 'code',
    label: 'Code Block',
    hint: 'Fenced code block',
    badge: '</>',
    keywords: ['code', 'fence', 'pre', 'snippet'],
  },
  {
    id: 'mermaid',
    label: 'Mermaid Diagram',
    hint: 'Flowchart, sequence, or state diagram',
    badge: '◇',
    keywords: ['mermaid', 'diagram', 'flowchart', 'sequence', 'chart', 'graph'],
  },
  {
    id: 'table',
    label: 'Table',
    hint: 'GFM 3x3 table',
    badge: '⊞',
    keywords: ['table', 'grid', 'matrix'],
  },
  {
    id: 'quote',
    label: 'Blockquote',
    hint: 'Quoted callout text',
    badge: '>',
    keywords: ['quote', 'blockquote', 'callout'],
  },
  {
    id: 'divider',
    label: 'Divider',
    hint: 'Horizontal separator line',
    badge: '—',
    keywords: ['divider', 'hr', 'line', 'separator', 'rule'],
  },
];

export function extractSlashQuery(textBeforeCaret: string): SlashQueryMatch | null {
  const match = /(?:^|\s)\/([^\s/]*)$/.exec(textBeforeCaret);
  if (!match) {
    return null;
  }
  const query = match[1] ?? '';
  return {
    query,
    slashLength: query.length + 1,
  };
}

export function filterSlashItems(query: string): SlashCommandItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return SLASH_COMMAND_ITEMS;
  }
  return SLASH_COMMAND_ITEMS.filter((item) => {
    if (item.id.toLowerCase().includes(normalized)) {
      return true;
    }
    if (item.label.toLowerCase().includes(normalized)) {
      return true;
    }
    return item.keywords.some((kw) => kw.toLowerCase().includes(normalized));
  });
}

type MilkdownCtx = Parameters<Parameters<Editor['config']>[0]>[0];

function executeSlashCommand(ctx: MilkdownCtx, view: EditorView, id: SlashCommandId): void {
  const commands = ctx.get(commandsCtx);

  switch (id) {
    case 'h1':
      commands.call(wrapInHeadingCommand.key, 1);
      break;
    case 'h2':
      commands.call(wrapInHeadingCommand.key, 2);
      break;
    case 'h3':
      commands.call(wrapInHeadingCommand.key, 3);
      break;
    case 'bullet':
      commands.call(wrapInBulletListCommand.key);
      break;
    case 'ordered':
      commands.call(wrapInOrderedListCommand.key);
      break;
    case 'task': {
      commands.call(wrapInBulletListCommand.key);
      const listItem = findParentNode((node) => node.type.name === 'list_item')(
        view.state.selection,
      );
      if (listItem) {
        view.dispatch(
          view.state.tr.setNodeMarkup(listItem.pos, undefined, {
            ...listItem.node.attrs,
            checked: false,
          }),
        );
      }
      break;
    }
    case 'code':
      commands.call(createCodeBlockCommand.key, '');
      break;
    case 'mermaid':
      commands.call(createCodeBlockCommand.key, 'mermaid');
      break;
    case 'table':
      commands.call(insertTableCommand.key, { row: 3, col: 3 });
      break;
    case 'quote':
      commands.call(wrapInBlockquoteCommand.key);
      break;
    case 'divider':
      commands.call(insertHrCommand.key);
      break;
  }
}

export const slashPlugin = slashFactory('marknoteSlash');

export function configureSlashMenu(ctx: MilkdownCtx): void {
  let provider: SlashProvider | null = null;
  let currentView: EditorView | null = null;
  let visible = false;
  let filteredItems: SlashCommandItem[] = [];
  let activeIndex = 0;
  let currentMatch: SlashQueryMatch | null = null;
  let dismissedKey: string | null = null;

  const menuEl = document.createElement('div');
  menuEl.className = 'marknote-slash-menu';
  menuEl.dataset.show = 'false';
  menuEl.setAttribute('role', 'listbox');
  menuEl.setAttribute('aria-label', 'Insert block');

  const getDismissKey = (view: EditorView, match: SlashQueryMatch): string => {
    return `${view.state.selection.from}:${match.query}`;
  };

  const renderMenuItems = (): void => {
    menuEl.replaceChildren();

    if (filteredItems.length === 0) {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'marknote-slash-empty';
      emptyEl.textContent = 'No matching commands';
      menuEl.appendChild(emptyEl);
      return;
    }

    if (activeIndex >= filteredItems.length) {
      activeIndex = 0;
    }

    filteredItems.forEach((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'marknote-slash-item';
      button.dataset.commandId = item.id;
      button.dataset.active = String(index === activeIndex);
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(index === activeIndex));

      const badge = document.createElement('span');
      badge.className = 'marknote-slash-badge';
      badge.textContent = item.badge;

      const textWrap = document.createElement('span');
      textWrap.className = 'marknote-slash-text';

      const label = document.createElement('span');
      label.className = 'marknote-slash-label';
      label.textContent = item.label;

      const hint = document.createElement('span');
      hint.className = 'marknote-slash-hint';
      hint.textContent = item.hint;

      textWrap.append(label, hint);
      button.append(badge, textWrap);

      button.addEventListener('mousedown', (event) => {
        event.preventDefault();
      });

      button.addEventListener('mouseenter', () => {
        if (activeIndex !== index) {
          activeIndex = index;
          syncActiveAttribute();
        }
      });

      button.addEventListener('click', (event) => {
        event.preventDefault();
        applySelection(item);
      });

      menuEl.appendChild(button);
    });
  };

  const syncActiveAttribute = (): void => {
    const buttons = menuEl.querySelectorAll<HTMLButtonElement>('.marknote-slash-item');
    buttons.forEach((btn, idx) => {
      const active = idx === activeIndex;
      btn.dataset.active = String(active);
      btn.setAttribute('aria-selected', String(active));
      if (active && typeof btn.scrollIntoView === 'function') {
        btn.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  const hideMenu = (): void => {
    visible = false;
    provider?.hide();
  };

  const applySelection = (item: SlashCommandItem): void => {
    if (!currentView || !currentMatch || !currentView.editable) {
      return;
    }
    const view = currentView;
    const caretPos = view.state.selection.from;
    const from = Math.max(0, caretPos - currentMatch.slashLength);

    view.dispatch(view.state.tr.delete(from, caretPos));
    executeSlashCommand(ctx, view, item.id);
    dismissedKey = null;
    currentMatch = null;
    activeIndex = 0;
    hideMenu();
    view.focus();
  };

  ctx.set(slashPlugin.key, {
    view: (editorView: EditorView) => {
      currentView = editorView;
      provider = new SlashProvider({
        content: menuEl,
        debounce: 0,
        offset: 6,
        shouldShow: (view: EditorView): boolean => {
          if (!view.editable) {
            currentMatch = null;
            return false;
          }

          const contentBefore = provider?.getContent(view);
          if (contentBefore == null) {
            currentMatch = null;
            dismissedKey = null;
            return false;
          }

          const match = extractSlashQuery(contentBefore);
          if (!match) {
            currentMatch = null;
            dismissedKey = null;
            return false;
          }

          const key = getDismissKey(view, match);
          if (dismissedKey === key) {
            return false;
          }
          dismissedKey = null;
          currentMatch = match;
          filteredItems = filterSlashItems(match.query);
          activeIndex = 0;
          renderMenuItems();
          return true;
        },
      });

      provider.onShow = () => {
        visible = true;
      };
      provider.onHide = () => {
        visible = false;
      };

      return {
        update: (view: EditorView, prevState: EditorState): void => {
          currentView = view;
          provider?.update(view, prevState);
        },
        destroy: (): void => {
          provider?.destroy();
          provider = null;
          menuEl.remove();
        },
      };
    },
    props: {
      handleKeyDown: (view: EditorView, event: KeyboardEvent): boolean => {
        if (!visible || menuEl.dataset.show !== 'true') {
          return false;
        }

        if (event.key === 'Escape') {
          event.preventDefault();
          if (currentMatch) {
            dismissedKey = getDismissKey(view, currentMatch);
          }
          hideMenu();
          return true;
        }

        if (filteredItems.length === 0) {
          return false;
        }

        if (event.key === 'ArrowDown') {
          event.preventDefault();
          activeIndex = (activeIndex + 1) % filteredItems.length;
          syncActiveAttribute();
          return true;
        }

        if (event.key === 'ArrowUp') {
          event.preventDefault();
          activeIndex = (activeIndex - 1 + filteredItems.length) % filteredItems.length;
          syncActiveAttribute();
          return true;
        }

        if (event.key === 'Enter' || event.key === 'Tab') {
          const selected = filteredItems[activeIndex];
          if (!selected) {
            return false;
          }
          event.preventDefault();
          applySelection(selected);
          return true;
        }

        return false;
      },
    },
  });
}
