import { remarkStringifyOptionsCtx, type Editor } from '@milkdown/core';
import { htmlSchema } from '@milkdown/preset-commonmark';
import type { Node as ProseMirrorNode } from '@milkdown/prose/model';
import type { NodeView } from '@milkdown/prose/view';
import { $nodeSchema, $view } from '@milkdown/utils';
import { remarkHtmlSupportPlugin, type MdastNode } from './htmlRemarkPlugin';
import { isHtmlComment, sanitizeHtmlToFragment } from './htmlSanitizer';

export { isHtmlComment, sanitizeHtmlToFragment, sanitizeStyle, sanitizeUrl } from './htmlSanitizer';

type MilkdownCtx = Parameters<Parameters<Editor['config']>[0]>[0];

interface StringifyState {
  containerFlow: (node: MdastNode, info: unknown) => string;
}

type CustomStringifyHandler = (
  node: MdastNode,
  parent: MdastNode | undefined,
  state: StringifyState,
  info: unknown,
) => string;

export const detailsBlockSchema = $nodeSchema('details_block', () => ({
  content: 'block+',
  group: 'block',
  defining: true,
  attrs: {
    open: { default: false, validate: 'boolean' },
    summaryHtml: { default: '', validate: 'string' },
    rawOpen: { default: '<details>', validate: 'string' },
    rawClose: { default: '</details>', validate: 'string' },
    blankAfterSummary: { default: true, validate: 'boolean' },
    blankBeforeClose: { default: true, validate: 'boolean' },
    innerIndent: { default: '', validate: 'string' },
  },
  parseDOM: [
    {
      tag: 'details.marknote-details',
      getAttrs: (dom) => {
        if (!(dom instanceof HTMLElement)) {
          return false;
        }
        return {
          open: dom.hasAttribute('open'),
          summaryHtml: dom.dataset.summaryHtml ?? '',
          rawOpen: dom.dataset.rawOpen ?? '<details>',
          rawClose: dom.dataset.rawClose ?? '</details>',
          blankAfterSummary: dom.dataset.blankAfterSummary !== 'false',
          blankBeforeClose: dom.dataset.blankBeforeClose !== 'false',
          innerIndent: dom.dataset.innerIndent ?? '',
        };
      },
      contentElement: '.marknote-details-content',
    },
  ],
  toDOM: (node) => [
    'details',
    {
      class: 'marknote-details',
      ...(node.attrs.open ? { open: '' } : {}),
      'data-summary-html': String(node.attrs.summaryHtml ?? ''),
      'data-raw-open': String(node.attrs.rawOpen ?? '<details>'),
      'data-raw-close': String(node.attrs.rawClose ?? '</details>'),
      'data-blank-after-summary': String(node.attrs.blankAfterSummary !== false),
      'data-blank-before-close': String(node.attrs.blankBeforeClose !== false),
      'data-inner-indent': String(node.attrs.innerIndent ?? ''),
    },
    ['summary', { class: 'marknote-details-summary' }, node.attrs.summaryHtml || 'Details'],
    ['div', { class: 'marknote-details-content' }, 0],
  ],
  parseMarkdown: {
    match: ({ type }) => type === 'detailsBlock',
    runner: (state, node, type) => {
      state
        .openNode(type, {
          open: Boolean(node.open),
          summaryHtml: typeof node.summaryHtml === 'string' ? node.summaryHtml : '',
          rawOpen: typeof node.rawOpen === 'string' ? node.rawOpen : '<details>',
          rawClose: typeof node.rawClose === 'string' ? node.rawClose : '</details>',
          blankAfterSummary: node.blankAfterSummary !== false,
          blankBeforeClose: node.blankBeforeClose !== false,
          innerIndent: typeof node.innerIndent === 'string' ? node.innerIndent : '',
        })
        .next(node.children)
        .closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'details_block',
    runner: (state, node) => {
      state
        .openNode('detailsBlock', undefined, {
          rawOpen: node.attrs.rawOpen,
          rawClose: node.attrs.rawClose,
          blankAfterSummary: node.attrs.blankAfterSummary,
          blankBeforeClose: node.attrs.blankBeforeClose,
          innerIndent: node.attrs.innerIndent,
        })
        .next(node.content)
        .closeNode();
    },
  },
}));

export const detailsBlockView = $view(detailsBlockSchema.node, () => {
  return (initialNode: ProseMirrorNode): NodeView => {
    let currentNode = initialNode;

    const detailsEl = document.createElement('details');
    detailsEl.className = 'marknote-details';
    detailsEl.open = Boolean(initialNode.attrs.open);

    const summaryEl = document.createElement('summary');
    summaryEl.className = 'marknote-details-summary';
    summaryEl.contentEditable = 'false';

    const renderSummary = (summaryHtml: string): void => {
      summaryEl.innerHTML = '';
      if (summaryHtml.trim()) {
        summaryEl.appendChild(sanitizeHtmlToFragment(summaryHtml, document));
      } else {
        summaryEl.textContent = 'Details';
      }
    };
    renderSummary(String(initialNode.attrs.summaryHtml ?? ''));

    const contentDOM = document.createElement('div');
    contentDOM.className = 'marknote-details-content';

    detailsEl.append(summaryEl, contentDOM);

    return {
      dom: detailsEl,
      contentDOM,
      update: (updatedNode: ProseMirrorNode): boolean => {
        if (updatedNode.type !== currentNode.type) {
          return false;
        }
        const prevSummary = currentNode.attrs.summaryHtml;
        const prevOpen = Boolean(currentNode.attrs.open);
        currentNode = updatedNode;
        if (Boolean(updatedNode.attrs.open) !== prevOpen) {
          detailsEl.open = Boolean(updatedNode.attrs.open);
        }
        if (updatedNode.attrs.summaryHtml !== prevSummary) {
          renderSummary(String(updatedNode.attrs.summaryHtml ?? ''));
        }
        return true;
      },
      stopEvent: (event: Event): boolean => {
        const target = event.target as Node | null;
        return target !== null && (target === summaryEl || summaryEl.contains(target));
      },
      ignoreMutation: (mutation): boolean => {
        const target = mutation.target;
        if (target === detailsEl && mutation.type === 'attributes') {
          return true;
        }
        return target === summaryEl || summaryEl.contains(target) || !contentDOM.contains(target);
      },
    };
  };
});

export const htmlContainerSchema = $nodeSchema('html_container', () => ({
  content: 'block+',
  group: 'block',
  defining: true,
  attrs: {
    tagName: { default: 'div', validate: 'string' },
    align: { default: '', validate: 'string' },
    rawOpen: { default: '<div>', validate: 'string' },
    rawClose: { default: '</div>', validate: 'string' },
  },
  parseDOM: [
    {
      tag: 'div.marknote-html-container',
      getAttrs: (dom) => {
        if (!(dom instanceof HTMLElement)) {
          return false;
        }
        return {
          tagName: dom.dataset.tagName ?? 'div',
          align: dom.dataset.align ?? '',
          rawOpen: dom.dataset.rawOpen ?? '<div>',
          rawClose: dom.dataset.rawClose ?? '</div>',
        };
      },
    },
  ],
  toDOM: (node) => {
    const align = typeof node.attrs.align === 'string' ? node.attrs.align : '';
    const attrs: Record<string, string> = {
      class: 'marknote-html-container',
      'data-tag-name': String(node.attrs.tagName ?? 'div'),
      'data-raw-open': String(node.attrs.rawOpen ?? '<div>'),
      'data-raw-close': String(node.attrs.rawClose ?? '</div>'),
    };
    if (align) {
      attrs['data-align'] = align;
      attrs.style = `text-align: ${align}`;
    }
    return ['div', attrs, 0];
  },
  parseMarkdown: {
    match: ({ type }) => type === 'htmlContainer',
    runner: (state, node, type) => {
      state
        .openNode(type, {
          tagName: typeof node.tagName === 'string' ? node.tagName : 'div',
          align: typeof node.align === 'string' ? node.align : '',
          rawOpen: typeof node.rawOpen === 'string' ? node.rawOpen : '<div>',
          rawClose: typeof node.rawClose === 'string' ? node.rawClose : '</div>',
        })
        .next(node.children)
        .closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'html_container',
    runner: (state, node) => {
      state
        .openNode('htmlContainer', undefined, {
          rawOpen: node.attrs.rawOpen,
          rawClose: node.attrs.rawClose,
        })
        .next(node.content)
        .closeNode();
    },
  },
}));

export const htmlCommentSchema = $nodeSchema('html_comment', () => ({
  group: 'block',
  atom: true,
  attrs: {
    value: { default: '', validate: 'string' },
  },
  parseDOM: [
    {
      tag: 'div.marknote-html-comment',
      getAttrs: (dom) => {
        if (!(dom instanceof HTMLElement)) {
          return false;
        }
        return { value: dom.dataset.value ?? '' };
      },
    },
  ],
  toDOM: (node) => [
    'div',
    {
      class: 'marknote-html-comment',
      'data-type': 'html-comment',
      'data-value': String(node.attrs.value ?? ''),
      hidden: '',
    },
  ],
  parseMarkdown: {
    match: ({ type }) => type === 'htmlComment',
    runner: (state, node, type) => {
      state.addNode(type, { value: typeof node.value === 'string' ? node.value : '' });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'html_comment',
    runner: (state, node) => {
      state.addNode('htmlComment', undefined, String(node.attrs.value ?? ''));
    },
  },
}));

export const htmlNodeView = $view(htmlSchema.node, () => {
  return (initialNode: ProseMirrorNode): NodeView => {
    let currentValue = String(initialNode.attrs.value ?? '');

    const dom = document.createElement('span');
    dom.contentEditable = 'false';

    const render = (rawHtml: string): void => {
      dom.innerHTML = '';
      if (isHtmlComment(rawHtml)) {
        dom.className = 'marknote-html-comment';
        dom.dataset.type = 'html-comment';
        dom.hidden = true;
        return;
      }
      dom.hidden = false;
      dom.className = 'marknote-html-inline';
      dom.dataset.type = 'html-rendered';
      dom.appendChild(sanitizeHtmlToFragment(rawHtml, document));
    };

    render(currentValue);

    return {
      dom,
      update: (updatedNode: ProseMirrorNode): boolean => {
        if (updatedNode.type !== initialNode.type) {
          return false;
        }
        const nextValue = String(updatedNode.attrs.value ?? '');
        if (nextValue !== currentValue) {
          currentValue = nextValue;
          render(nextValue);
        }
        return true;
      },
      ignoreMutation: (): boolean => true,
    };
  };
});

export function configureHtmlSupport(ctx: MilkdownCtx): void {
  const customHandlers: Record<string, CustomStringifyHandler> = {
    detailsBlock: (node, _parent, state, info) => {
      const rawOpen = typeof node.rawOpen === 'string' ? node.rawOpen : '<details>';
      const rawClose = typeof node.rawClose === 'string' ? node.rawClose : '</details>';
      const blankAfterSummary = node.blankAfterSummary !== false;
      const blankBeforeClose = node.blankBeforeClose !== false;
      const innerIndent = typeof node.innerIndent === 'string' ? node.innerIndent : '';

      const body = state.containerFlow(node, info);
      if (!body) {
        return `${rawOpen}\n${rawClose}`;
      }

      const indentedBody =
        !blankAfterSummary && innerIndent
          ? body
              .split('\n')
              .map((line) => (line ? `${innerIndent}${line}` : line))
              .join('\n')
          : body;

      const openSep = blankAfterSummary ? '\n\n' : '\n';
      const closeSep = blankBeforeClose ? '\n\n' : '\n';
      return `${rawOpen}${openSep}${indentedBody}${closeSep}${rawClose}`;
    },
    htmlContainer: (node, _parent, state, info) => {
      const rawOpen = typeof node.rawOpen === 'string' ? node.rawOpen : '<div>';
      const rawClose = typeof node.rawClose === 'string' ? node.rawClose : '</div>';
      const body = state.containerFlow(node, info);
      if (!body) {
        return `${rawOpen}\n${rawClose}`;
      }
      return `${rawOpen}\n\n${body}\n\n${rawClose}`;
    },
    htmlComment: (node) => (typeof node.value === 'string' ? node.value : ''),
  };

  ctx.update(remarkStringifyOptionsCtx, (prev) => ({
    ...prev,
    handlers: {
      ...prev.handlers,
      ...customHandlers,
    } as typeof prev.handlers,
  }));
}

export const htmlSupportPlugins = [
  remarkHtmlSupportPlugin,
  detailsBlockSchema,
  detailsBlockView,
  htmlContainerSchema,
  htmlCommentSchema,
  htmlNodeView,
].flat();
