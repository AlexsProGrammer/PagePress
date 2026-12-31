// The text of a page or entry that the search can find

import type { FieldDefinition } from '@pagepress/types';

const TEXT_PROPS = ['text', 'htmlContent', 'title', 'description', 'heading', 'label', 'alt'] as const;

const strip = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ');

interface Node {
  props?: Record<string, unknown>;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
  hidden?: boolean;
}

/**
 * The text of the elements everybody can see. An element with conditions, and what is in it, is left
 * out, so that the search does not show what only some visitors get
 */
function treeText(content: Record<string, unknown> | null): string[] {
  const tree = (content ?? {}) as Record<string, Node>;
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    const node = tree[id];
    if (!node || node.hidden || seen.has(id)) return;
    seen.add(id);
    const props = node.props ?? {};
    const rules = (props.visibilityRules ?? (props.metadata as { visibilityRules?: unknown } | undefined)?.visibilityRules) as
      { enabled?: boolean } | undefined;
    if (rules?.enabled) return;
    for (const key of TEXT_PROPS) if (typeof props[key] === 'string') out.push(strip(props[key]));
    if (Array.isArray(props.items)) {
      for (const item of props.items) if (typeof item === 'string') out.push(strip(item));
    }
    for (const child of [...(node.nodes ?? []), ...Object.values(node.linkedNodes ?? {})]) walk(child);
  };
  walk('ROOT');
  return out;
}

function fieldTexts(fields: FieldDefinition[], data: Record<string, unknown>): string[] {
  return fields.flatMap((field) => {
    const value = data[field.key];
    switch (field.type) {
      case 'text': case 'longtext': return typeof value === 'string' ? [value] : [];
      case 'richtext': return typeof value === 'string' ? [strip(value)] : [];
      case 'select': return (Array.isArray(value) ? value : [value]).flatMap((one) =>
        field.options?.find((option) => option.value === one)?.label ?? []);
      case 'group': return value ? fieldTexts(field.fields ?? [], value as Record<string, unknown>) : [];
      case 'repeater': return Array.isArray(value)
        ? value.flatMap((item) => fieldTexts(field.fields ?? [], item as Record<string, unknown>)) : [];
      default: return [];
    }
  });
}

export function extractSearchText(
  content: Record<string, unknown> | null,
  fields: FieldDefinition[] = [],
  data: Record<string, unknown> = {},
): string {
  return [...fieldTexts(fields, data), ...treeText(content)].join(' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100_000);
}
