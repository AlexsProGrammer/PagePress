// What the code editor suggests besides the language itself: the theme's variables, the classes
// of the site and %root%

import { themeToCss, type ThemeValues } from './themeValues';
import { t } from '@/i18n';

export interface CodeSuggestion {
  label: string;
  insertText: string;
  kind: 'variable' | 'class' | 'root';
  detail: string;
}

export function themeVariables(theme: ThemeValues): string[] {
  return [...new Set(themeToCss(theme).match(/--pp-[\w-]+(?=\s*:)/g) ?? [])];
}

export function codeSuggestions(language: string, theme: ThemeValues, classNames: readonly string[]): CodeSuggestion[] {
  const classes = classNames.map((name): CodeSuggestion => ({
    // In HTML the class goes into the attribute, elsewhere it is a selector
    label: language === 'html' ? name : `.${name}`,
    insertText: language === 'html' ? name : `.${name}`,
    kind: 'class',
    detail: t('Class of the site'),
  }));
  const variables = themeVariables(theme).map((name): CodeSuggestion => ({
    label: name,
    insertText: name,
    kind: 'variable',
    detail: t('Theme variable'),
  }));
  const root: CodeSuggestion[] = language === 'css'
    ? [{ label: '%root%', insertText: '%root%', kind: 'root', detail: t('This element') }]
    : [];
  return [...root, ...variables, ...classes];
}
