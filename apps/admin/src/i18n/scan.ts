/// <reference types="node" />
// Reads the sources of the admin, for the check of the translations. Only used by tests

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const CALLS = new Set(['t', 'translate']);
const ATTRIBUTES = new Set(['title', 'placeholder', 'aria-label', 'alt', 'label', 'description', 'hint', 'confirmLabel', 'emptyText', 'tooltip']);
/** What stands for itself in every language */
const NAMES = new Set(['PagePress', 'CSS', 'HTML', 'JavaScript', 'URL', 'SEO', 'API']);

export function sourceFiles(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    if (statSync(path).isDirectory()) return name === 'test' || name === 'i18n' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [path] : [];
  });
}

export interface Scan {
  /** Every text that is translated, with a file that uses it */
  keys: Map<string, string>;
  /** Texts on screen that nothing translates */
  plain: string[];
}

export function scan(root: string): Scan {
  const keys = new Map<string, string>();
  const plain: string[] = [];
  for (const path of sourceFiles(root)) {
    const file = relative(root, path);
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
    const report = (text: string) => {
      if (/\p{L}{2,}/u.test(text) && !NAMES.has(text) && !/^[a-z0-9_.:/#@-]+$/.test(text)) plain.push(`${file}: ${text}`);
    };
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && CALLS.has(node.expression.text)) {
        const [first] = node.arguments;
        if (first && ts.isStringLiteralLike(first)) keys.set(first.text, keys.get(first.text) ?? file);
      }
      if (ts.isJsxText(node) && !/^<(code|kbd|pre)\b/.test(node.parent.getText(source))) report(node.text.trim());
      if (ts.isJsxAttribute(node) && ATTRIBUTES.has(node.name.getText(source)) && node.initializer && ts.isStringLiteral(node.initializer)) {
        report(node.initializer.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { keys, plain };
}
