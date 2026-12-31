// Small pure rules that decide what may reach a page. They apply to everybody

import type { RenderEnv } from './define.js';

const ALLOWED_TAGS = new Set([
  'div', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'span',
  'figure', 'figcaption', 'ul', 'ol', 'li', 'p', 'blockquote', 'address', 'details', 'summary',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
]);

/** Custom attributes with these names hold a URL */
const URL_ATTRS = new Set([
  'href', 'src', 'action', 'formaction', 'poster', 'data', 'background', 'cite', 'ping', 'xlink:href',
]);

export const SAFE_SCHEMES: ReadonlySet<string> = new Set(['http', 'https', 'mailto', 'tel']);

export function isAllowedTag(tag: unknown): tag is string {
  return typeof tag === 'string' && ALLOWED_TAGS.has(tag.toLowerCase());
}

export function safeTag(tag: unknown): string {
  return isAllowedTag(tag) ? tag.toLowerCase() : 'div';
}

export function isUrlAttr(name: string): boolean {
  return URL_ATTRS.has(name.toLowerCase());
}

/** http, https, mailto, tel, relative and # URLs. Anything else becomes '' */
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

/** JavaScript that cannot close its script tag. Nothing else is changed */
export function safeScript(js: string): string {
  return js.replace(/<\/(script)/gi, '<\\/$1');
}

/** The only way content gets into `dangerouslySetInnerHTML`: cleaned by the environment first */
export function safeHtml(
  env: RenderEnv,
  kind: 'rich' | 'code',
  html: string,
  { prefix = '', wrap }: { prefix?: string; wrap?: (clean: string) => string } = {},
): { __html: string } {
  const clean = env.sanitize(html, kind);
  return { __html: prefix + (wrap ? wrap(clean) : clean) };
}

/** Attributes React would leave out when their value is empty, although the page wrote them */
const BOOLEAN_ATTRS = new Set([
  'hidden', 'disabled', 'inert', 'readonly', 'required', 'open', 'autofocus', 'multiple', 'checked',
  'selected', 'novalidate', 'autoplay', 'controls', 'loop', 'muted', 'download',
]);

/** Names React keeps for itself. A page cannot use them as attributes */
const REACT_NAMES = new Set(['key', 'ref', 'children', 'classname', 'innerhtml', '__proto__', 'defaultvalue', 'defaultchecked']);

/** Checked custom attributes, as React wants them */
export function reactAttributes(attributes: Record<string, string>): Record<string, string | boolean> {
  return Object.fromEntries(
    Object.entries(attributes)
      .filter(([name]) => !REACT_NAMES.has(name.toLowerCase()))
      .map(([name, raw]) => {
        const lower = name.toLowerCase();
        if (raw === '' && BOOLEAN_ATTRS.has(lower)) return [name, true] as const;
        return [name, isUrlAttr(name) ? safeUrl(raw) : raw] as const;
      }),
  );
}
