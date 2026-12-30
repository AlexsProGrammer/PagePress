// PagePress v0.0.38 - 2026-12-30
// The code editor's Monaco, from the admin's own files. The editor used to load it from a CDN,
// which the content security policy does not allow (plan 19)

import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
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
