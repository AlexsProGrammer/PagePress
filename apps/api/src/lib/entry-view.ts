// How an entry is shown on the public site. Types with a builder show what was built. The others
// get a plain list of their fields, until there are templates per type (plan 34)

import { and, eq, inArray } from 'drizzle-orm';
import { isEmptyValue, type FieldDefinition, type LinkValue } from '@pagepress/types';
import { db } from './db.js';
import { entries } from './schema.js';
import { sanitizeRichText, safeUrl } from './content-safety.js';
import type { LoadedEntry } from './entries.js';

const escape = (value: unknown) => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** The row that the renderer of pages reads */
export function entryRow(entry: LoadedEntry) {
  return {
    ...entry,
    parentId: null,
    isHomepage: false,
    settings: entry.settings,
    headerTemplateId: entry.headerTemplateId ?? entry.typeInfo.settings.headerTemplateId ?? null,
    footerTemplateId: entry.footerTemplateId ?? entry.typeInfo.settings.footerTemplateId ?? null,
  };
}

/** Only entries that are live are named and linked */
async function related(ids: string[]): Promise<Map<string, { title: string; path: string | null }>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select({ id: entries.id, title: entries.title, path: entries.path }).from(entries)
    .where(and(inArray(entries.id, ids), eq(entries.published, true)));
  return new Map(rows.map((row) => [row.id, row]));
}

const link = (url: string, text: string, newTab = false) =>
  `<a href="${escape(safeUrl(url))}"${newTab ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escape(text)}</a>`;

async function fieldHtml(field: FieldDefinition, value: unknown): Promise<string> {
  if (isEmptyValue(value)) return '';
  const label = (options: FieldDefinition['options'], one: unknown) =>
    options?.find((option) => option.value === one)?.label ?? String(one);
  const image = (url: unknown) => `<img src="${escape(safeUrl(url))}" alt="" loading="lazy" style="max-width:100%;height:auto">`;
  switch (field.type) {
    case 'richtext': return sanitizeRichText(String(value));
    case 'longtext': return `<p style="white-space:pre-line">${escape(value)}</p>`;
    case 'switch': return `<p>${value ? 'Yes' : 'No'}</p>`;
    case 'select': return `<p>${(Array.isArray(value) ? value : [value]).map((one) => escape(label(field.options, one))).join(', ')}</p>`;
    case 'link': {
      const { url, label: text, newTab } = value as LinkValue;
      return `<p>${link(url, text || url, newTab)}</p>`;
    }
    case 'image': return image(value);
    case 'gallery': return (value as string[]).map(image).join('');
    case 'file': return `<p>${link(String(value), String(value).split('/').pop() ?? 'File')}</p>`;
    case 'relation': {
      const ids = value as string[];
      const found = await related(ids);
      const items = ids.flatMap((id) => {
        const entry = found.get(id);
        return entry ? [`<li>${entry.path ? link(entry.path, entry.title) : escape(entry.title)}</li>`] : [];
      });
      return items.length ? `<ul>${items.join('')}</ul>` : '';
    }
    case 'group': return fieldsHtml(field.fields ?? [], value as Record<string, unknown>);
    case 'repeater': {
      const items = await Promise.all((value as Array<Record<string, unknown>>).map((item) => fieldsHtml(field.fields ?? [], item)));
      return items.map((item) => `<div>${item}</div>`).join('');
    }
    default: return `<p>${escape(value)}</p>`;
  }
}

async function fieldsHtml(fields: FieldDefinition[], data: Record<string, unknown>): Promise<string> {
  const parts = await Promise.all(fields.map(async (field) => {
    const html = await fieldHtml(field, data[field.key]);
    return html && `<section class="pp-field pp-field-${field.key}"><h2>${escape(field.label)}</h2>${html}</section>`;
  }));
  return parts.join('');
}

/** The body for renderPage: nothing for builder types, whose content it renders itself */
export async function entryBody(entry: LoadedEntry, { working = false }): Promise<{ bodyHtml?: string }> {
  if (entry.typeInfo.settings.builder) return {};
  const data = (working && entry.draftData) || entry.data;
  return {
    bodyHtml: `<article class="pp-entry" style="max-width:48rem;margin:0 auto;padding:2rem 1rem"><h1>${escape(entry.title)}</h1>${await fieldsHtml(entry.fields, data)}</article>`,
  };
}
