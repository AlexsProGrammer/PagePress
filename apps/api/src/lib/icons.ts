// The Lucide icons of the public site, as React elements. They come from lucide-static, so the
// markup is the one the site always had

import * as lucideIcons from 'lucide-static';
import { parseDocument } from 'htmlparser2';
import { createElement, type ReactNode } from 'react';

interface Dom {
  name?: string;
  attribs?: Record<string, string>;
  children?: Dom[];
}

/** `stroke-width` as React wants it: `strokeWidth` */
function propName(name: string): string {
  if (name === 'class') return 'className';
  return name.startsWith('aria-') || name.startsWith('data-')
    ? name
    : name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());
}

function toElement(node: Dom, key: number, extra: Record<string, unknown> = {}): ReactNode {
  if (!node.name) return null;
  const props = Object.fromEntries(Object.entries(node.attribs ?? {}).map(([name, value]) => [propName(name), value]));
  const children = (node.children ?? []).filter((child) => child.name).map((child, i) => toElement(child, i));
  return createElement(node.name, { key, ...props, ...extra }, ...children);
}

/** The icon as an inline SVG, or nothing for a name that does not exist */
export function iconElement(name: unknown, size: number, strokeWidth: number): ReactNode {
  if (typeof name !== 'string' || !Object.hasOwn(lucideIcons, name)) return null;
  const svg = (lucideIcons as unknown as Record<string, string>)[name]!;
  const root = (parseDocument(svg, { xmlMode: true }) as unknown as Dom).children?.find((node) => node.name === 'svg');
  return root ? toElement(root, 0, { width: size, height: size, strokeWidth, 'aria-hidden': 'true' }) : null;
}
