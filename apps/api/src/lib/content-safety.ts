// PagePress v0.0.23 - 2026-12-30
// Small pure rules that decide what may reach a page. They apply to everybody.

import sanitizeHtml from 'sanitize-html';

const ALLOWED_TAGS = new Set([
  'div', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'span',
  'figure', 'figcaption', 'ul', 'ol', 'li', 'p', 'blockquote', 'address', 'details', 'summary',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
]);

const ATTR_NAME = /^[a-zA-Z][a-zA-Z0-9:_.-]*$/;

/** Custom attributes with these names hold a URL */
const URL_ATTRS = new Set([
  'href', 'src', 'action', 'formaction', 'poster', 'data', 'background', 'cite', 'ping', 'xlink:href',
]);

const SAFE_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

export function isAllowedTag(tag: unknown): tag is string {
  return typeof tag === 'string' && ALLOWED_TAGS.has(tag.toLowerCase());
}

export function safeTag(tag: unknown): string {
  return isAllowedTag(tag) ? tag.toLowerCase() : 'div';
}

/**
 * Whether an attribute name can run code: event handlers, inline documents,
 * or a name that could break out of the tag
 */
export function isDangerousAttrName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    !ATTR_NAME.test(name) ||
    lower.startsWith('on') ||
    lower === 'srcdoc' ||
    lower === 'dangerouslysetinnerhtml'
  );
}

/** Attribute names that may be written to a page. `id` and `style` are set by the renderer. */
export function safeAttrName(name: unknown): name is string {
  if (typeof name !== 'string' || isDangerousAttrName(name)) return false;
  const lower = name.toLowerCase();
  return lower !== 'id' && lower !== 'style';
}

export function isUrlAttr(name: string): boolean {
  return URL_ATTRS.has(name.toLowerCase());
}

/**
 * http, https, mailto, tel, relative and # URLs. Anything else becomes ''.
 */
export function safeUrl(url: unknown): string {
  if (typeof url !== 'string') return '';
  // Browsers ignore control characters and spaces inside a scheme
  // eslint-disable-next-line no-control-regex
  const compact = url.replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact)?.[1];
  return scheme && !SAFE_SCHEMES.has(scheme.toLowerCase()) ? '' : url.trim();
}

/** CSS that cannot close its style tag */
export function safeCss(css: string): string {
  return css.replace(/<\//g, '<\\/');
}

/** JavaScript that cannot close its script tag. Nothing else is changed. */
export function safeScript(js: string): string {
  return js.replace(/<\/(script)/gi, '<\\/$1');
}

/** Letters, digits, `_` and `-`, so an ID is safe in HTML and in a CSS selector */
export function safeId(id: unknown): string {
  return typeof id === 'string' ? id.replace(/[^\p{L}\p{N}_-]/gu, '') : '';
}

// ─── Rich text ─────────────────────────────────────────────────────────

export const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat([
    'img', 'video', 'source', 'iframe', 'svg', 'path', 'circle', 'rect',
    'line', 'polyline', 'polygon', 'g', 'defs', 'use', 'symbol',
    'span', 'div', 'section', 'article', 'aside', 'nav', 'header', 'footer', 'main',
    'figure', 'figcaption', 'details', 'summary', 'mark', 'time',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  ]),
  allowedAttributes: {
    ...sanitizeHtml.defaults.allowedAttributes,
    '*': ['class', 'id', 'style', 'data-*', 'role', 'aria-*', 'loading', 'decoding'],
    img: ['src', 'alt', 'width', 'height', 'loading', 'decoding'],
    video: ['src', 'poster', 'autoplay', 'muted', 'loop', 'playsinline', 'controls'],
    source: ['src', 'type'],
    iframe: ['src', 'width', 'height', 'frameborder', 'allowfullscreen', 'allow', 'title'],
    a: ['href', 'target', 'rel'],
    svg: ['xmlns', 'viewBox', 'width', 'height', 'fill', 'stroke', 'stroke-width'],
    path: ['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'],
  },
  allowedSchemes: [...SAFE_SCHEMES],
  allowedIframeHostnames: ['www.youtube.com', 'youtube.com', 'player.vimeo.com', 'vimeo.com'],
};

export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html, SANITIZE_OPTIONS);
}
