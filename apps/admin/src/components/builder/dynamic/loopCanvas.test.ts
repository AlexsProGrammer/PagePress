import { describe, expect, it } from 'vitest';
import { itemValue, type ContentType } from '@pagepress/types';
import { otherItems } from '../adapter/LoopCanvas';
import { itemSourcesOf } from './itemSources';

const type = (slug: string, fields: Array<[string, string, string?]>) => ({
  slug,
  fields: fields.map(([key, kind, target]) => ({ id: key, key, type: kind, label: key, target })),
}) as unknown as ContentType;

describe('loops on the canvas', () => {
  it('offers the fields of the type, with those of related entries', () => {
    const types = [type('project', [['price', 'number'], ['client', 'relation', 'client'], ['rows', 'repeater']]), type('client', [['logo', 'image']])];
    const fields = itemSourcesOf(types, 'project').map((source) => source.field);
    expect(fields).toEqual(expect.arrayContaining(['item.title', 'item.author.name', 'item.price', 'item.client.title', 'item.client.logo']));
    expect(fields).not.toContain('item.rows');
    expect(itemSourcesOf(types, 'unknown')).toEqual([]);
  });

  it('shows the other items as the server rendered them, cleaned', () => {
    const html = '<div data-pp-loop="a"><div class="pp-loop-item">one</div><div class="pp-loop-item"><p>two<img src=x onerror="alert(1)"></p></div></div>';
    const items = otherItems(html);
    expect(items).toHaveLength(2);
    expect(items[0]).toBe('one');
    expect(items[1]).not.toContain('onerror');
  });

  it('reads a value of an entry and of what it refers to', () => {
    const client = { title: 'Ada', slug: '', url: '', date: '', authorName: '', fields: {}, related: {} };
    const item = { ...client, title: 'House', authorName: 'bob', related: { client } };
    expect(['title', 'author.name', 'client.title', 'missing'].map((path) => itemValue(item, path))).toEqual(['House', 'bob', 'Ada', '']);
  });
});
