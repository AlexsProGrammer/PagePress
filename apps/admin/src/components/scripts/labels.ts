// What the types, positions and conditions of a script are called

import type { ScriptConditions, ScriptInput } from '@pagepress/types';
import { t } from '@/i18n';

export const TYPE_LABELS = { js: 'JavaScript', css: 'CSS', html: 'HTML', server: t('Server (TypeScript)') } as const;
export const POSITION_LABELS = { head: t('Head'), body_start: t('Start of body'), body_end: t('End of body') } as const;
export const LOADING_LABELS = { normal: t('Normal'), defer: t('Defer'), async: t('Async'), module: t('Module') } as const;
export const CONSENT_LABELS = { necessary: t('Necessary (always runs)'), statistics: t('Statistics'), marketing: t('Marketing') } as const;
export const SCOPE_LABELS = { site: t('Whole site'), pages: t('Certain pages'), templates: t('Templates'), types: t('Content types') } as const;
export const LOGIN_LABELS = { any: t('Everybody'), logged_in: t('Only logged in'), logged_out: t('Only logged out') } as const;

export const LANGUAGES: Record<ScriptInput['type'], string> = { js: 'javascript', css: 'css', html: 'html', server: 'typescript' };

export function describeConditions(conditions: ScriptConditions): string {
  const { scope, pages, templates, types, login } = conditions;
  const where = scope === 'pages' ? `${pages.length} page(s)`
    : scope === 'templates' ? `${templates.length} template(s)`
      : scope === 'types' ? types.map((type) => (type === 'post' ? t('Posts') : t('Pages'))).join(', ') || t('Nowhere')
        : t('Whole site');
  return login === 'any' ? where : `${where}, ${LOGIN_LABELS[login].toLowerCase()}`;
}
