// What the types, positions and conditions of a script are called

import type { ScriptConditions, ScriptInput } from '@pagepress/types';

export const TYPE_LABELS = { js: 'JavaScript', css: 'CSS', html: 'HTML', server: 'Server (TypeScript)' } as const;
export const POSITION_LABELS = { head: 'Head', body_start: 'Start of body', body_end: 'End of body' } as const;
export const LOADING_LABELS = { normal: 'Normal', defer: 'Defer', async: 'Async', module: 'Module' } as const;
export const CONSENT_LABELS = { necessary: 'Necessary (always runs)', statistics: 'Statistics', marketing: 'Marketing' } as const;
export const SCOPE_LABELS = { site: 'Whole site', pages: 'Certain pages', templates: 'Templates', types: 'Content types' } as const;
export const LOGIN_LABELS = { any: 'Everybody', logged_in: 'Only logged in', logged_out: 'Only logged out' } as const;

export const LANGUAGES: Record<ScriptInput['type'], string> = { js: 'javascript', css: 'css', html: 'html', server: 'typescript' };

export function describeConditions(conditions: ScriptConditions): string {
  const { scope, pages, templates, types, login } = conditions;
  const where = scope === 'pages' ? `${pages.length} page(s)`
    : scope === 'templates' ? `${templates.length} template(s)`
      : scope === 'types' ? types.map((type) => (type === 'post' ? 'Posts' : 'Pages')).join(', ') || 'Nowhere'
        : 'Whole site';
  return login === 'any' ? where : `${where}, ${LOGIN_LABELS[login].toLowerCase()}`;
}
