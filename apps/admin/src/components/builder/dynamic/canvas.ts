// PagePress v0.0.33 - 2026-12-30
// Pure helpers for the canvas: what a block shows and whether it is shown in the builder's preview

import type { Device, DynamicBindings, DynamicDataField, VisibilityContext } from '@pagepress/types';
import { t } from '@/i18n';

/**
 * The value of a field on the canvas: the open page's own title and slug first, then the values
 * the server resolved. Empty when neither has it
 */
export function fieldValueFrom(
  page: { title: string; slug: string } | null,
  resolved: Record<string, string>,
  field: DynamicDataField,
): string {
  if (page && field === 'page.title') return page.title;
  if (page && field === 'page.slug') return page.slug;
  return resolved[field] ?? '';
}

/** Whom the preview shows the page to: the logged-in user, or one of the three test viewers */
export type PreviewViewer = 'self' | 'visitor' | 'editor' | 'admin';

export const PREVIEW_VIEWERS: { value: PreviewViewer; label: string }[] = [
  { value: 'self', label: t('Me') },
  { value: 'visitor', label: t('Visitor') },
  { value: 'editor', label: t('Editor') },
  { value: 'admin', label: t('Admin') },
];

/**
 * The block's props with the bound ones replaced, as on the public page: the value, or the fallback
 * when the value is empty. Bound text replaces rich text too
 */
export function bindProps<P extends object>(
  props: P,
  bindings: DynamicBindings | undefined,
  valueOf: (field: DynamicDataField) => string,
): P {
  if (!bindings) return props;

  const next = { ...props } as Record<string, unknown>;
  for (const [prop, binding] of Object.entries(bindings)) {
    const value = valueOf(binding.field);
    const shown = value || binding.fallback;
    if (!shown) continue;

    next[prop] = shown;
    if (prop === 'text') next.htmlContent = '';
  }
  return next as P;
}

/** What the rules of the block are tested against in the preview */
export function previewContext(
  viewer: PreviewViewer,
  account: { role: string } | null,
  isHomepage: boolean,
): VisibilityContext {
  switch (viewer) {
    case 'visitor':
      return { loggedIn: false, role: 'visitor', isHomepage };
    case 'editor':
      return { loggedIn: true, role: 'editor', isHomepage };
    case 'admin':
      return { loggedIn: true, role: 'admin', isHomepage };
    case 'self':
      return account
        ? { loggedIn: true, role: account.role, isHomepage }
        : { loggedIn: false, role: 'visitor', isHomepage };
  }
}

/** The device of the canvas. Mobile portrait counts as mobile, as in the conditions */
export function canvasDevice(breakpoint: string): Device {
  if (breakpoint === 'tablet') return 'tablet';
  if (breakpoint === 'desktop') return 'desktop';
  return 'mobile';
}
