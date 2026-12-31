// What the blocks need from the browser: icons and sanitizing

import DOMPurify from 'dompurify';
import type { RenderEnv } from '@pagepress/blocks';
import { hasLucideIcon, LucideByName } from '@/lib/lucide-by-name';

export function sanitizeHtml(html: string, kind: 'rich' | 'code'): string {
  return kind === 'rich'
    ? DOMPurify.sanitize(html)
    : DOMPurify.sanitize(html, { ADD_TAGS: ['iframe', 'style'], ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder', 'scrolling'] });
}

export const clientIcon: RenderEnv['icon'] = (name, size, strokeWidth) =>
  typeof name === 'string' && hasLucideIcon(name) ? <LucideByName name={name} size={size} strokeWidth={strokeWidth} /> : null;
