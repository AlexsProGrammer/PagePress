// The starter layouts that come with PagePress: listing them, and filling in what they ask for

import { STARTER_VARIABLE_LABELS, wrapInDocument, type StarterKind, type StarterSummary, type TreeNode } from '@pagepress/types';
import { escapeHtml } from '@pagepress/blocks';
import { toDocument, toTree } from './build.js';
import { PAGES, pageSections } from './pages.js';
import { SECTIONS } from './sections.js';

export { STARTER_IMAGES } from './images.js';

/** Shown where nothing was typed in */
const SAMPLES: Record<string, string> = {
  company_name: 'Your company',
  phone: '+43 000 000000',
  email: 'hello@example.com',
  address: 'Main Street 1, Town',
};

const PLACEHOLDER = new RegExp(`\\{\\{(${Object.keys(STARTER_VARIABLE_LABELS).join('|')})\\}\\}`, 'g');

/** The variables used anywhere in the content */
function variablesOf(content: unknown): string[] {
  const found = new Set([...JSON.stringify(content).matchAll(PLACEHOLDER)].map((match) => match[1]!));
  return Object.keys(STARTER_VARIABLE_LABELS).filter((name) => found.has(name));
}

/**
 * Put the values into the texts. One pass, so a value cannot bring in another variable.
 * In the props that hold HTML the value is escaped; React escapes the others
 */
function fill(value: unknown, key: string, values: Record<string, string>): unknown {
  if (typeof value === 'string') {
    return value.replace(PLACEHOLDER, (_match, name: string) => {
      const given = values[name]?.trim() || SAMPLES[name]!;
      return key === 'htmlContent' ? escapeHtml(given) : given;
    });
  }
  // The entries of a list belong to the key of the list
  if (Array.isArray(value)) return value.map((item) => fill(item, key, values));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, fill(item, name, values)]));
  }
  return value;
}

/** A page starter is a whole document, a section one element with everything inside it */
function build(id: string): { kind: StarterKind; content: Record<string, unknown> } | null {
  const page = PAGES.find((p) => p.id === id);
  if (page) return { kind: 'page', content: toDocument(pageSections(page)) as unknown as Record<string, unknown> };
  const section = SECTIONS.find((s) => s.id === id);
  return section ? { kind: 'section', content: toTree(section.build()) as unknown as Record<string, unknown> } : null;
}

export function listStarters(): StarterSummary[] {
  return [
    ...PAGES.map((p) => ({ ...p, kind: 'page' as const })),
    ...SECTIONS.map((s) => ({ ...s, kind: 'section' as const })),
  ].map(({ id, kind, name, description, category }) => ({ id, kind, name, description, category, variables: variablesOf(build(id)!.content) }));
}

/**
 * The content of a starter with the values filled in, or null for an unknown one.
 * Some list items hold HTML in `items`; a section's lists are fixed texts without variables
 */
export function starterContent(id: string, values: Record<string, string> = {}): { kind: StarterKind; content: Record<string, unknown> } | null {
  const starter = build(id);
  return starter && { kind: starter.kind, content: fill(starter.content, '', values) as Record<string, unknown> };
}

/** As a document, for the preview */
export function starterDocument(id: string): Record<string, unknown> | null {
  const starter = starterContent(id);
  if (!starter) return null;
  if (starter.kind === 'page') return starter.content;
  const tree = starter.content as unknown as { rootId: string; nodes: Record<string, TreeNode> };
  return wrapInDocument(tree) as unknown as Record<string, unknown>;
}
