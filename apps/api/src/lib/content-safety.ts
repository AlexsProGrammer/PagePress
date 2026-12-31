// PagePress v0.0.23 - 2026-12-30
// Small pure rules that decide what may reach a page. They apply to everybody.

import sanitizeHtml from 'sanitize-html';
import { SAFE_SCHEMES } from '@pagepress/blocks';

export { isDangerousAttrName, safeAttrName, safeId } from '@pagepress/types';
export { isAllowedTag, safeTag, isUrlAttr, safeUrl, safeCss, safeScript } from '@pagepress/blocks';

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
