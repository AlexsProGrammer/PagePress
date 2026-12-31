// The form on a page of its own, for a browser without JavaScript: with the errors and what was typed,
// or with the answer after sending

import type { FormState } from '@pagepress/blocks/server';
import type { FormDefinition } from './form-definition.js';
import { getSettings } from './settings-service.js';
import { getTheme } from './theme-service.js';
import { loadStyleClasses } from './style-classes.js';
import { buildFullPage, renderContent } from './renderer.js';
import { getFormSettings } from './form-settings.js';
import type { Viewer } from './render-context.js';
import type { MemberInfo } from '@pagepress/plugin-sdk';
import type { SiteLanguage } from '@pagepress/types';

export async function renderFormPage(form: FormDefinition, viewer: Viewer | null, state: Partial<Omit<FormState, 'key'>>,
  member: MemberInfo | null = null, lang?: SiteLanguage): Promise<string> {
  const [settings, theme, classes, formSettings] = await Promise.all([getSettings(), getTheme(), loadStyleClasses(), getFormSettings()]);
  // Only the form, without what is around it on the page
  const content = {
    ...form.content,
    ROOT: { type: { resolvedName: 'Container' }, props: {}, nodes: [form.nodeId], linkedNodes: {} },
  };
  const result = await renderContent(content, 'form', theme, {
    documentKey: form.documentKey,
    globals: form.globals,
    classes,
    context: { site: settings, page: null, viewer, member, item: null, lang },
    lang,
    turnstileSiteKey: formSettings.turnstileSiteKey,
    formState: { key: form.key, values: state.values ?? {}, errors: state.errors ?? {}, message: state.message, failure: state.failure },
  });
  return buildFullPage({
    title: form.name,
    language: lang?.tag ?? settings.language,
    theme,
    bodyHtml: result.html,
    css: result.css,
    scripts: result.scripts,
    noIndex: true,
    noFollow: true,
  });
}
