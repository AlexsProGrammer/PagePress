// The fields of the current entry that the picker offers: of the loop around the element, or of the
// example entry

import { useEditor, type Node } from '@craftjs/core';
import type { ContentType, FieldDefinition } from '@pagepress/types';
import type { DynamicDataSourceItem } from '@/api';
import { useContentTypes } from '@/api/entries';
import { useDynamicDataStore } from './dynamicDataStore';
import { t } from '@/i18n';

/** Field types that have one value to show, and what kind of value it is */
const VALUE_TYPES: Partial<Record<FieldDefinition['type'], DynamicDataSourceItem['valueType']>> = {
  text: 'text', longtext: 'text', number: 'text', switch: 'text', select: 'text', colour: 'text',
  date: 'date', link: 'url', file: 'url', image: 'image', gallery: 'image', relation: 'text',
};

const source = (
  path: string, label: string, valueType: DynamicDataSourceItem['valueType'],
): DynamicDataSourceItem => ({
  field: `item.${path}`, label, category: 'item', description: `item.${path}`, valueType,
});

const BASE = [
  source('title', t('Title'), 'text'),
  source('url', t('Address'), 'url'),
  source('date', t('Date'), 'date'),
  source('slug', t('Slug'), 'text'),
  source('author.name', t('Author Name'), 'text'),
];

const fieldsOf = (type: ContentType) => type.fields.flatMap((field) => {
  const valueType = VALUE_TYPES[field.type];
  return valueType ? [{ field, valueType }] : [];
});

export function itemSourcesOf(types: readonly ContentType[], slug: string): DynamicDataSourceItem[] {
  const type = types.find((one) => one.slug === slug);
  if (!type) return [];
  return [
    ...BASE,
    ...fieldsOf(type).flatMap(({ field, valueType }) => {
      const own = source(field.key, field.label, valueType);
      const target = field.type === 'relation' ? types.find((one) => one.slug === field.target) : undefined;
      if (!target) return [own];
      return [
        own,
        source(`${field.key}.title`, `${field.label}: Title`, 'text'),
        source(`${field.key}.url`, `${field.label}: Address`, 'url'),
        ...fieldsOf(target).map((one) => source(`${field.key}.${one.field.key}`, `${field.label}: ${one.field.label}`, one.valueType)),
      ];
    }),
  ];
}

/** The type of the loop the selected element is in, or null outside a loop */
export function useLoopType(skipSelf = false): string | null {
  return useEditor((state) => {
    let id: string | null | undefined = [...state.events.selected][0];
    if (skipSelf && id) id = state.nodes[id]?.data.parent;
    while (id) {
      const node: Node | undefined = state.nodes[id];
      if (node?.data.name === 'QueryLoop' || node?.data.displayName === 'Query Loop') {
        return { type: String(node.data.props.type ?? 'post') };
      }
      id = node?.data.parent;
    }
    return { type: null };
  }).type;
}

export function useItemSources(): DynamicDataSourceItem[] {
  const loopType = useLoopType();
  const exampleType = useDynamicDataStore((s) => s.item?.type);
  const slug = loopType ?? exampleType;
  // Only fetched where there is an entry, so that selecting an element asks the server for nothing
  const types = useContentTypes(!!slug).data ?? [];
  return slug ? itemSourcesOf(types, slug) : [];
}
