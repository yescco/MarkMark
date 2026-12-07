const DROPPED_HTML_TAGS = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed',
  'applet', 'noscript', 'template', 'svg', 'math', 'form', 'input',
  'button', 'select', 'textarea',
]);

const ALLOWED_HTML_TAGS = new Set([
  'a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'bdo',
  'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col',
  'colgroup', 'data', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt',
  'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'picture',
  'pre', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'section', 'small',
  'source', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul', 'var', 'wbr',
]);

const GLOBAL_SAFE_ATTRS = new Set(['title', 'dir', 'lang', 'id']);

const TAG_SAFE_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading']),
  source: new Set(['src', 'srcset', 'media', 'type']),
  details: new Set(['open']),
  td: new Set(['colspan', 'rowspan', 'align', 'valign']),
  th: new Set(['colspan', 'rowspan', 'align', 'valign']),
  ol: new Set(['start', 'type', 'reversed']),
  li: new Set(['value']),
  col: new Set(['span']),
  colgroup: new Set(['span']),
  div: new Set(['align']),
  p: new Set(['align']),
  h1: new Set(['align']),
  h2: new Set(['align']),
  h3: new Set(['align']),
  h4: new Set(['align']),
  h5: new Set(['align']),
  h6: new Set(['align']),
  table: new Set(['align']),
};

const SAFE_STYLE_PROPERTIES = new Set([
  'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height',
  'text-align', 'vertical-align', 'display', 'margin', 'margin-top',
  'margin-right', 'margin-bottom', 'margin-left', 'padding', 'padding-top',
  'padding-right', 'padding-bottom', 'padding-left', 'border-radius',
]);

export const SAFE_ALIGN_VALUES = new Set(['left', 'right', 'center', 'justify']);

export function isHtmlComment(rawHtml: string): boolean {
  const trimmed = rawHtml.trim();
  return trimmed.length > 0 && /^(?:<!--[\s\S]*?-->\s*)+$/.test(trimmed);
}

export function sanitizeUrl(rawUrl: string, kind: 'href' | 'src'): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  const normalized = Array.from(trimmed)
    .filter((ch) => ch.charCodeAt(0) > 32)
    .join('')
    .toLowerCase();

  if (normalized.startsWith('javascript:') || normalized.startsWith('vbscript:')) {
    return null;
  }
  if (normalized.startsWith('data:')) {
    const isSafeImageData =
      kind === 'src' &&
      /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|svg\+xml);/i.test(normalized);
    return isSafeImageData ? trimmed : null;
  }
  if (
    normalized.startsWith('http://') ||
    normalized.startsWith('https://') ||
    normalized.startsWith('mailto:') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../') ||
    !/^[a-z][a-z0-9+.-]*:/i.test(normalized)
  ) {
    return trimmed;
  }
  return null;
}

export function sanitizeStyle(rawStyle: string): string | null {
  const safeDecls: string[] = [];
  for (const part of rawStyle.split(';')) {
    const colonIdx = part.indexOf(':');
    if (colonIdx <= 0) {
      continue;
    }
    const prop = part.slice(0, colonIdx).trim().toLowerCase();
    const val = part.slice(colonIdx + 1).trim();
    if (!SAFE_STYLE_PROPERTIES.has(prop) || !val) {
      continue;
    }
    if (/[\\<>]|\/\*|\*\/|(?:url\s*\(|expression\s*\(|javascript:|@import)/i.test(val)) {
      continue;
    }
    safeDecls.push(`${prop}: ${val}`);
  }
  return safeDecls.length > 0 ? `${safeDecls.join('; ')};` : null;
}

function sanitizeSrcset(rawSrcset: string): string | null {
  const entries = rawSrcset.split(',').map((entry) => entry.trim()).filter(Boolean);
  const safeEntries: string[] = [];
  for (const entry of entries) {
    const parts = entry.split(/\s+/);
    const url = parts[0] ? sanitizeUrl(parts[0], 'src') : null;
    if (!url) {
      continue;
    }
    safeEntries.push(parts.length > 1 ? `${url} ${parts.slice(1).join(' ')}` : url);
  }
  return safeEntries.length > 0 ? safeEntries.join(', ') : null;
}

function sanitizeAttrValue(name: string, value: string): string | null {
  switch (name) {
    case 'style':
      return sanitizeStyle(value);
    case 'href':
      return sanitizeUrl(value, 'href');
    case 'src':
      return sanitizeUrl(value, 'src');
    case 'srcset':
      return sanitizeSrcset(value);
    case 'align': {
      const normalized = value.trim().toLowerCase();
      return SAFE_ALIGN_VALUES.has(normalized) ? normalized : null;
    }
    case 'target':
      return value === '_blank' || value === '_self' ? value : null;
    default:
      return value;
  }
}

function sanitizeNodeInto(source: Node, targetParent: Node, doc: Document): void {
  if (source.nodeType === 3) {
    targetParent.appendChild(doc.createTextNode(source.textContent ?? ''));
    return;
  }
  if (source.nodeType !== 1) {
    return;
  }

  const el = source as Element;
  const tag = el.tagName.toLowerCase();

  if (DROPPED_HTML_TAGS.has(tag)) {
    return;
  }
  if (!ALLOWED_HTML_TAGS.has(tag)) {
    for (const child of Array.from(el.childNodes)) {
      sanitizeNodeInto(child, targetParent, doc);
    }
    return;
  }

  const clean = doc.createElement(tag);
  const tagAttrs = TAG_SAFE_ATTRS[tag];

  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith('on')) {
      continue;
    }
    if (name !== 'style' && !GLOBAL_SAFE_ATTRS.has(name) && !tagAttrs?.has(name)) {
      continue;
    }
    const safeVal = sanitizeAttrValue(name, attr.value);
    if (safeVal !== null) {
      clean.setAttribute(name, safeVal);
    }
  }

  if (tag === 'a' && clean.getAttribute('target') === '_blank') {
    const relTokens = new Set((clean.getAttribute('rel') ?? '').split(/\s+/).filter(Boolean));
    relTokens.add('noopener');
    relTokens.add('noreferrer');
    clean.setAttribute('rel', Array.from(relTokens).join(' '));
  }

  for (const child of Array.from(el.childNodes)) {
    sanitizeNodeInto(child, clean, doc);
  }
  targetParent.appendChild(clean);
}

export function sanitizeHtmlToFragment(rawHtml: string, doc: Document = document): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  if (!rawHtml.trim() || isHtmlComment(rawHtml)) {
    return fragment;
  }

  if (typeof DOMParser !== 'undefined') {
    const parsed = new DOMParser().parseFromString(rawHtml, 'text/html');
    for (const child of Array.from(parsed.body.childNodes)) {
      sanitizeNodeInto(child, fragment, doc);
    }
    return fragment;
  }

  const template = doc.createElement('template');
  template.innerHTML = rawHtml;
  for (const child of Array.from(template.content.childNodes)) {
    sanitizeNodeInto(child, fragment, doc);
  }
  return fragment;
}
