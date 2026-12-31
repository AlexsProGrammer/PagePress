// PagePress v0.0.38 - 2026-12-30
// The code editor's Monaco, from the admin's own files. The editor used to load it from a CDN,
// which the content security policy does not allow (plan 19)

import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import { DEFAULT_THEME } from '@pagepress/types';
import { codeSuggestions } from '@/components/builder/code/suggestions';
import { useGlobalSettingsStore } from '@/components/builder/global/globalSettingsStore';
import { useStyleClassStore } from '@/stores/styleClasses';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

/** Each language has its own worker, and the rest use the general one */
const workers: Record<string, new () => Worker> = {
  json: jsonWorker,
  css: cssWorker,
  scss: cssWorker,
  less: cssWorker,
  html: htmlWorker,
  handlebars: htmlWorker,
  razor: htmlWorker,
  javascript: tsWorker,
  typescript: tsWorker,
};

(self as unknown as { MonacoEnvironment: { getWorker: (id: string, label: string) => Worker } }).MonacoEnvironment = {
  getWorker(_id, label) {
    const Worker = workers[label] ?? editorWorker;
    return new Worker();
  },
};

loader.config({ monaco });

// Besides the language's own suggestions: theme variables, the site's classes and %root%
for (const language of ['css', 'html', 'javascript']) {
  monaco.languages.registerCompletionItemProvider(language, {
    triggerCharacters: ['-', '%', '.'],
    provideCompletionItems(model, position) {
      const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      const typed = /[%.\w-]*$/.exec(before)?.[0] ?? '';
      const range = new monaco.Range(position.lineNumber, position.column - typed.length, position.lineNumber, position.column);
      const theme = useGlobalSettingsStore.getState().themeSettings ?? DEFAULT_THEME;
      const classes = useStyleClassStore.getState().classes.map((cls) => cls.name);
      return {
        suggestions: codeSuggestions(language, theme, classes).map((suggestion) => ({
          label: suggestion.label,
          insertText: suggestion.insertText,
          detail: suggestion.detail,
          kind: suggestion.kind === 'variable' ? monaco.languages.CompletionItemKind.Variable : monaco.languages.CompletionItemKind.Value,
          range,
        })),
      };
    },
  });
}
