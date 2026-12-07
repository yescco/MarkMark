import { remarkCtx } from '@milkdown/core';
import { $remark } from '@milkdown/utils';
import { isHtmlComment, SAFE_ALIGN_VALUES } from './htmlSanitizer';

export interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
  url?: string;
  alt?: string | null;
  title?: string | null;
  [key: string]: unknown;
}

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img',
  'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const BLOCK_CONTAINER_PARENTS = new Set([
  'root', 'blockquote', 'listItem', 'detailsBlock', 'htmlContainer',
]);

const SPLIT_CONTAINER_TAGS = new Set([
  'div', 'center', 'p', 'section', 'article', 'aside', 'figure',
]);

const PHRASING_PARENTS = new Set([
  'paragraph', 'heading', 'tableCell', 'emphasis', 'strong', 'delete', 'link',
]);

function escapeHtmlText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function extractStandaloneHtml(node: MdastNode): string | null {
  if (node.type === 'html' && typeof node.value === 'string') {
    return node.value;
  }
  if (
    node.type === 'paragraph' &&
    Array.isArray(node.children) &&
    node.children.length === 1 &&
    node.children[0]?.type === 'html' &&
    typeof node.children[0].value === 'string'
  ) {
    return node.children[0].value;
  }
  return null;
}

function extractAlignAttr(openTag: string, tagName: string): string {
  if (tagName.toLowerCase() === 'center') {
    return 'center';
  }
  const alignMatch = /\balign\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(openTag);
  const rawAlign = (alignMatch?.[1] ?? alignMatch?.[2] ?? alignMatch?.[3] ?? '')
    .trim()
    .toLowerCase();
  return SAFE_ALIGN_VALUES.has(rawAlign) ? rawAlign : '';
}

function dedentLines(text: string): { dedented: string; indent: string } {
  const lines = text.split(/\r?\n/);
  let commonIndent: string | null = null;

  for (const line of lines) {
    if (!line.trim()) {
      continue;
    }
    const leading = /^([ \t]*)/.exec(line)?.[1] ?? '';
    if (commonIndent === null) {
      commonIndent = leading;
    } else {
      let i = 0;
      while (i < commonIndent.length && i < leading.length && commonIndent[i] === leading[i]) {
        i += 1;
      }
      commonIndent = commonIndent.slice(0, i);
    }
  }

  const indent = commonIndent ?? '';
  if (!indent) {
    return { dedented: lines.join('\n'), indent: '' };
  }
  const dedented = lines
    .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
    .join('\n');
  return { dedented, indent };
}

function normalizeStandaloneHtmlInChildren(children: MdastNode[]): MdastNode[] {
  return children.map((child) => {
    if (child.type !== 'html') {
      return child;
    }
    const value = child.value ?? '';
    return isHtmlComment(value)
      ? { type: 'htmlComment', value }
      : { type: 'paragraph', children: [child] };
  });
}

function parseSingleBlockDetails(
  rawHtml: string,
  parseMarkdown: (md: string) => MdastNode,
): MdastNode | null {
  const trimmed = rawHtml.trim();
  const openMatch = /^<details\b([^>]*)>/i.exec(trimmed);
  if (!openMatch || !/<\/details>\s*$/i.test(trimmed)) {
    return null;
  }

  // Ensure the outer <details> closes only at the end of the block
  let depth = 0;
  const tagRegex = /<\/?details\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  let closesAtEnd = false;
  while ((match = tagRegex.exec(trimmed)) !== null) {
    depth += match[0].startsWith('</') ? -1 : 1;
    if (depth === 0) {
      closesAtEnd = match.index + match[0].length === trimmed.length;
      break;
    }
  }
  if (!closesAtEnd) {
    return null;
  }

  const rawOpenTag = openMatch[0];
  const open = /\bopen(?:\s*=|\s|>)/i.test(rawOpenTag);
  const afterOpen = trimmed.slice(rawOpenTag.length);
  const closeIdx = afterOpen.toLowerCase().lastIndexOf('</details>');
  if (closeIdx < 0) {
    return null;
  }
  const rawCloseTag = afterOpen.slice(closeIdx);
  let inner = afterOpen.slice(0, closeIdx);

  let rawSummaryPart = '';
  let summaryHtml = '';
  const summaryMatch = /^(\s*<summary\b[^>]*>([\s\S]*?)<\/summary>)/i.exec(inner);
  if (summaryMatch) {
    rawSummaryPart = summaryMatch[1];
    summaryHtml = summaryMatch[2];
    inner = inner.slice(rawSummaryPart.length);
  }

  const blankAfterSummary = /^\r?\n[ \t]*\r?\n/.test(inner);
  const blankBeforeClose = /\r?\n[ \t]*\r?\n[ \t]*$/.test(inner);
  const strippedInner = inner.replace(/^\s*\r?\n/, '').replace(/\r?\n[ \t]*$/, '');
  const { dedented, indent } = dedentLines(strippedInner);

  let children: MdastNode[] = [];
  if (dedented.trim()) {
    const parsed = parseMarkdown(dedented);
    const rawChildren = Array.isArray(parsed.children) ? parsed.children : [];
    children = transformBlockChildren(normalizeStandaloneHtmlInChildren(rawChildren), parseMarkdown);
  }
  if (children.length === 0) {
    children = [{ type: 'paragraph', children: [] }];
  }

  return {
    type: 'detailsBlock',
    open,
    summaryHtml,
    rawOpen: `${rawOpenTag}${rawSummaryPart}`.replace(/\r\n/g, '\n'),
    rawClose: rawCloseTag.replace(/\r\n/g, '\n'),
    blankAfterSummary,
    blankBeforeClose,
    innerIndent: indent,
    children,
  };
}

function findMatchingClosingHtmlIndex(
  nodes: MdastNode[],
  startIndex: number,
  tagName: string,
): number {
  const openPattern = new RegExp(`^\\s*<${tagName}\\b(?![^>]*\\/>)[^>]*>`, 'i');
  const standaloneClosePattern = new RegExp(`^\\s*</${tagName}\\s*>\\s*$`, 'i');
  const inlineClosePattern = new RegExp(`</${tagName}\\s*>`, 'i');
  let depth = 1;

  for (let i = startIndex + 1; i < nodes.length; i += 1) {
    const html = extractStandaloneHtml(nodes[i]);
    if (html === null) {
      continue;
    }
    if (standaloneClosePattern.test(html)) {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    } else if (openPattern.test(html) && !inlineClosePattern.test(html)) {
      depth += 1;
    }
  }
  return -1;
}

function tryBuildSplitDetailsBlock(
  nodes: MdastNode[],
  startIndex: number,
  rawHtml: string,
  parseMarkdown: (md: string) => MdastNode,
): { node: MdastNode; endIndex: number } | null {
  const openMatch = /^\s*(<details\b([^>]*)>)([\s\S]*)$/i.exec(rawHtml);
  if (!openMatch || /<\/details>\s*$/i.test(rawHtml)) {
    return null;
  }

  const closeIndex = findMatchingClosingHtmlIndex(nodes, startIndex, 'details');
  if (closeIndex === -1) {
    return null;
  }

  const rawOpenTag = openMatch[1];
  const open = /\bopen(?:\s*=|\s|>)/i.test(rawOpenTag);
  let summaryHtml = '';
  let rawOpen = rawHtml;
  let contentStart = startIndex + 1;
  let leadingBlocks: MdastNode[] = [];

  const inlineSummaryMatch = /^(\s*<summary\b[^>]*>([\s\S]*?)<\/summary>)([\s\S]*)$/i.exec(
    openMatch[3],
  );
  if (inlineSummaryMatch) {
    summaryHtml = inlineSummaryMatch[2];
    rawOpen = `${rawOpenTag}${inlineSummaryMatch[1]}`;
    const trailing = inlineSummaryMatch[3].trim();
    if (trailing) {
      const parsed = parseMarkdown(trailing);
      if (Array.isArray(parsed.children)) {
        leadingBlocks = normalizeStandaloneHtmlInChildren(parsed.children);
      }
    }
  } else if (startIndex + 1 < closeIndex) {
    const nextHtml = extractStandaloneHtml(nodes[startIndex + 1]);
    const nextSummaryMatch = nextHtml
      ? /^\s*<summary\b[^>]*>([\s\S]*?)<\/summary>\s*$/i.exec(nextHtml)
      : null;
    if (nextSummaryMatch) {
      summaryHtml = nextSummaryMatch[1];
      rawOpen = `${rawOpenTag}\n${nextHtml!.trim()}`;
      contentStart = startIndex + 2;
    }
  }

  const rawClose = extractStandaloneHtml(nodes[closeIndex]) ?? '</details>';
  const rawInner = [...leadingBlocks, ...nodes.slice(contentStart, closeIndex)];
  const transformedInner = transformBlockChildren(rawInner, parseMarkdown);
  const children =
    transformedInner.length > 0 ? transformedInner : [{ type: 'paragraph', children: [] }];

  return {
    node: {
      type: 'detailsBlock',
      open,
      summaryHtml,
      rawOpen: rawOpen.replace(/\r\n/g, '\n'),
      rawClose: rawClose.replace(/\r\n/g, '\n'),
      blankAfterSummary: true,
      blankBeforeClose: true,
      innerIndent: '',
      children,
    },
    endIndex: closeIndex,
  };
}

function tryBuildSplitHtmlContainer(
  nodes: MdastNode[],
  startIndex: number,
  rawHtml: string,
  parseMarkdown: (md: string) => MdastNode,
): { node: MdastNode; endIndex: number } | null {
  const openMatch = /^\s*<([a-z][a-z0-9-]*)\b([^>]*)>\s*$/i.exec(rawHtml);
  if (!openMatch || rawHtml.trim().endsWith('/>')) {
    return null;
  }

  const tagName = openMatch[1].toLowerCase();
  if (!SPLIT_CONTAINER_TAGS.has(tagName)) {
    return null;
  }

  const closeIndex = findMatchingClosingHtmlIndex(nodes, startIndex, tagName);
  if (closeIndex === -1) {
    return null;
  }

  const rawClose = extractStandaloneHtml(nodes[closeIndex]) ?? `</${tagName}>`;
  const transformedInner = transformBlockChildren(
    nodes.slice(startIndex + 1, closeIndex),
    parseMarkdown,
  );
  const children =
    transformedInner.length > 0 ? transformedInner : [{ type: 'paragraph', children: [] }];

  return {
    node: {
      type: 'htmlContainer',
      tagName,
      align: extractAlignAttr(rawHtml, tagName),
      rawOpen: rawHtml.replace(/\r\n/g, '\n'),
      rawClose: rawClose.replace(/\r\n/g, '\n'),
      children,
    },
    endIndex: closeIndex,
  };
}

function transformBlockChildren(
  nodes: MdastNode[],
  parseMarkdown: (md: string) => MdastNode,
): MdastNode[] {
  const result: MdastNode[] = [];

  for (let i = 0; i < nodes.length; i += 1) {
    const current = nodes[i];
    const rawHtml = extractStandaloneHtml(current);

    if (rawHtml !== null) {
      if (isHtmlComment(rawHtml)) {
        result.push({ type: 'htmlComment', value: rawHtml });
        continue;
      }

      const singleDetails = parseSingleBlockDetails(rawHtml, parseMarkdown);
      if (singleDetails) {
        result.push(singleDetails);
        continue;
      }

      const splitDetails = tryBuildSplitDetailsBlock(nodes, i, rawHtml, parseMarkdown);
      if (splitDetails) {
        result.push(splitDetails.node);
        i = splitDetails.endIndex;
        continue;
      }

      const splitContainer = tryBuildSplitHtmlContainer(nodes, i, rawHtml, parseMarkdown);
      if (splitContainer) {
        result.push(splitContainer.node);
        i = splitContainer.endIndex;
        continue;
      }
    }

    transformMdastNode(current, parseMarkdown);
    result.push(current);
  }

  return result;
}

function serializeInlineNodeToHtml(node: MdastNode): string | null {
  switch (node.type) {
    case 'html':
      return typeof node.value === 'string' ? node.value : '';
    case 'text':
      return typeof node.value === 'string' ? escapeHtmlText(node.value) : '';
    case 'break':
      return '<br/>';
    case 'inlineCode':
      return `<code>${escapeHtmlText(typeof node.value === 'string' ? node.value : '')}</code>`;
    case 'emphasis': {
      const inner = serializeInlineListToHtml(node.children ?? []);
      return inner === null ? null : `<em>${inner}</em>`;
    }
    case 'strong': {
      const inner = serializeInlineListToHtml(node.children ?? []);
      return inner === null ? null : `<strong>${inner}</strong>`;
    }
    case 'delete': {
      const inner = serializeInlineListToHtml(node.children ?? []);
      return inner === null ? null : `<del>${inner}</del>`;
    }
    case 'image': {
      const src = escapeHtmlText(typeof node.url === 'string' ? node.url : '');
      const alt = escapeHtmlText(typeof node.alt === 'string' ? node.alt : '');
      return `<img src="${src}" alt="${alt}"/>`;
    }
    default:
      return null;
  }
}

function serializeInlineListToHtml(nodes: MdastNode[]): string | null {
  let out = '';
  for (const node of nodes) {
    const part = serializeInlineNodeToHtml(node);
    if (part === null) {
      return null;
    }
    out += part;
  }
  return out;
}

function parseTrailingUnclosedTag(html: string): string | null {
  const stack: string[] = [];
  const tagRegex = /<\/?([a-z][a-z0-9-]*)\b([^>]*)>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(html)) !== null) {
    const full = match[0];
    const tag = match[1].toLowerCase();
    if (full.startsWith('</')) {
      const idx = stack.lastIndexOf(tag);
      if (idx !== -1) {
        stack.splice(idx, 1);
      }
    } else if (!VOID_HTML_TAGS.has(tag) && !full.endsWith('/>')) {
      stack.push(tag);
    }
  }

  return stack.at(-1) ?? null;
}

function pairInlineHtmlChildren(children: MdastNode[]): MdastNode[] {
  const work = [...children];
  const result: MdastNode[] = [];

  for (let i = 0; i < work.length; i += 1) {
    const current = work[i];
    if (current.type !== 'html' || typeof current.value !== 'string') {
      result.push(current);
      continue;
    }

    const openTag = parseTrailingUnclosedTag(current.value);
    if (!openTag) {
      result.push(current);
      continue;
    }

    const closeSingleRegex = new RegExp(`</${openTag}\\s*>`, 'i');
    const closeGlobalRegex = new RegExp(`</${openTag}\\s*>`, 'gi');
    const openGlobalRegex = new RegExp(`<${openTag}\\b(?![^>]*\\/>)[^>]*>`, 'gi');
    let depth = 1;
    let matchIndex = -1;

    for (let j = i + 1; j < work.length; j += 1) {
      const candidate = work[j];
      if (candidate.type === 'html' && typeof candidate.value === 'string') {
        const opens = candidate.value.match(openGlobalRegex)?.length ?? 0;
        const closes = candidate.value.match(closeGlobalRegex)?.length ?? 0;
        depth += opens - closes;
        if (depth <= 0 && closeSingleRegex.test(candidate.value)) {
          matchIndex = j;
          break;
        }
      }
    }

    if (matchIndex === -1) {
      result.push(current);
      continue;
    }

    const merged = serializeInlineListToHtml(work.slice(i, matchIndex + 1));
    if (merged === null) {
      result.push(current);
      continue;
    }

    const mergedNode: MdastNode = { type: 'html', value: merged };
    if (parseTrailingUnclosedTag(merged) !== null && matchIndex < work.length - 1) {
      work.splice(i, matchIndex - i + 1, mergedNode);
      i -= 1;
    } else {
      result.push(mergedNode);
      i = matchIndex;
    }
  }

  return result;
}

function transformMdastNode(
  node: MdastNode,
  parseMarkdown: (md: string) => MdastNode,
): void {
  if (!Array.isArray(node.children)) {
    return;
  }

  if (BLOCK_CONTAINER_PARENTS.has(node.type)) {
    node.children = transformBlockChildren(node.children, parseMarkdown);
    return;
  }

  for (const child of node.children) {
    transformMdastNode(child, parseMarkdown);
  }

  if (PHRASING_PARENTS.has(node.type)) {
    node.children = pairInlineHtmlChildren(node.children);
  }
}

export const remarkHtmlSupportPlugin = $remark(
  'remarkHtmlSupport',
  (ctx) => () => (tree) => {
    const parseMarkdown = (markdown: string): MdastNode => {
      const processor = ctx.get(remarkCtx);
      return processor.parse(markdown) as unknown as MdastNode;
    };
    transformMdastNode(tree as unknown as MdastNode, parseMarkdown);
  },
);
