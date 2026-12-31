// The server data of the account and data blocks. Entries are only read through the queries of loops,
// so that the same rules decide what a visitor sees

import { and, eq } from 'drizzle-orm';
import { loopQuerySchema, MEMBER_FIELD_TYPES, type ContentType, type FieldDefinition } from '@pagepress/types';
import type { AccountData, MemberDataResult, Props } from '@pagepress/blocks';
import { db } from './db.js';
import { entries, users } from './schema.js';
import { entryVisible, mayAct, typeReadable } from './access.js';
import { getMemberSettings, findToken } from './members.js';
import { fieldText, ITEM_COLUMNS, runQuery, toItems, typesOf, sourceOf, type QueryCache } from './query-entries.js';
import { writableFields } from './member-entries.js';
import type { ContentItem, RenderContext } from './render-context.js';

/** A path of this site, never another one */
export const localPath = (value: unknown, fallback = ''): string =>
  (typeof value === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(value) && value.length <= 500 ? value : fallback);

export async function accountData(_props: Props, context: RenderContext, path: string): Promise<AccountData> {
  const settings = await getMemberSettings();
  const query = context.query ?? {};
  const invite = query.invite && await findToken(query.invite, 'invite') ? query.invite : '';
  const resetToken = query.token && await findToken(query.token, 'reset') ? query.token : '';
  return {
    personal: true,
    member: context.member ? { name: context.member.name, email: context.member.email, profile: context.member.profile } : null,
    csrf: context.member?.csrf ?? '',
    registration: settings.registration,
    fields: settings.profileFields,
    notice: query.pp ?? '',
    error: query.pp_error ?? (query.token && !resetToken ? 'link' : ''),
    invite,
    resetToken,
    next: localPath(query.next),
    back: localPath(path, '/pp-account/profile'),
  };
}

const list = (value: unknown) => String(value ?? '').split(',').map((one) => one.trim()).filter(Boolean).slice(0, 20);
const SHOWN = ['title', 'date'];

function columnOf(type: ContentType, key: string): { key: string; label: string; field?: FieldDefinition } | null {
  if (key === 'title') return { key, label: 'Title' };
  if (key === 'date') return { key, label: 'Date' };
  const field = type.fields.find((one) => one.key === key);
  return field ? { key, label: field.label, field } : null;
}

const textOf = (item: ContentItem, key: string) => (key === 'title' ? item.title : key === 'date' ? item.date : item.fields[key] ?? '');

/** The entry a detail block is about: the one of the page, or `?entry=` of the address */
async function entryOf(context: RenderContext, item: ContentItem | null, type: ContentType, cache: QueryCache) {
  const id = item?.type === type.slug ? item.id : context.query?.entry;
  if (!id) return null;
  const [row] = await db.select({ ...ITEM_COLUMNS, memberId: entries.memberId, access: entries.access, published: entries.published, deletedAt: entries.deletedAt })
    .from(entries).leftJoin(users, eq(users.id, entries.authorId))
    .where(and(eq(entries.id, id), eq(entries.typeId, type.id)));
  // Unpublished entries are shown to nobody but their owner
  if (!row || row.deletedAt || !entryVisible(type, row, cache.audience)) return null;
  if (!row.published && !(row.memberId && row.memberId === cache.audience.member?.id)) return null;
  return { row, item: (await toItems([row], cache))[0]! };
}

async function allVisible(type: ContentType, mine: boolean, cache: QueryCache): Promise<ContentItem[]> {
  const items: ContentItem[] = [];
  // Enough for a dashboard without reading everything at once
  for (let page = 1; page <= 20; page++) {
    const result = await runQuery(type, { query: loopQuerySchema.parse({ type: type.slug, mine, limit: 100, pagination: 'numbers' }), page }, cache);
    items.push(...result.items);
    if (page >= result.totalPages) break;
  }
  return items;
}

export async function memberData(props: Props, context: RenderContext, item: ContentItem | null, path: string, cache: QueryCache): Promise<MemberDataResult> {
  const type = (await typesOf(cache)).find((one) => one.slug === props.type);
  if (!type) return { personal: true, empty: 'Choose a content type.' };
  const form = await accountData(props, context, path);
  const nothing = (empty: string): MemberDataResult => ({ personal: true, empty });
  const member = context.member ?? null;
  const view = props.view;

  if (view === 'form') {
    let entry: Awaited<ReturnType<typeof entryOf>> = null;
    if (props.mode === 'edit') {
      entry = await entryOf(context, item, type, cache);
      if (!entry || !mayAct(type, 'update', member, entry.row.memberId)) return nothing('There is nothing to change here.');
    } else if (!mayAct(type, 'create', member)) {
      return nothing(member ? 'You cannot create entries here.' : 'Log in to continue.');
    }
    const source = entry && sourceOf(entry.item);
    return {
      personal: true,
      form,
      entryForm: {
        type: type.slug,
        entry: entry?.row.id ?? '',
        ...(type.settings.access?.writable.includes('title') && { title: entry?.row.title ?? '' }),
        fields: writableFields(type).filter((field) => MEMBER_FIELD_TYPES.includes(field.type)).map((field) => ({
          key: field.key, type: field.type, label: field.label, required: field.required, options: field.options,
          value: source?.data[field.key],
        })),
      },
    };
  }

  if (view === 'detail' || view === 'actions') {
    const entry = await entryOf(context, item, type, cache);
    if (!entry) return nothing('Not found.');
    if (view === 'actions') {
      const update = mayAct(type, 'update', member, entry.row.memberId);
      const canDelete = mayAct(type, 'delete', member, entry.row.memberId);
      const editPath = localPath(props.editPath);
      if (!update && !canDelete) return nothing('');
      return {
        personal: true, form,
        actions: {
          type: type.slug, entry: entry.row.id, canDelete, after: localPath(props.afterPath, '/'),
          ...(update && editPath && { editHref: `${editPath}?entry=${entry.row.id}` }),
        },
      };
    }
    const source = sourceOf(entry.item)!;
    const wanted = list(props.fields);
    const fields = wanted.length ? wanted.flatMap((key) => type.fields.find((field) => field.key === key) ?? []) : type.fields;
    return {
      personal: true,
      detail: {
        title: entry.row.title,
        values: fields.map((field) => ({
          label: field.label,
          text: field.type === 'relation' ? entry.item.fields[field.key] ?? '' : fieldText(field, source.data[field.key]),
        })),
      },
    };
  }

  if (!typeReadable(type, cache.audience)) return nothing(member ? 'Nothing to show.' : 'Log in to continue.');
  const mine = props.mine === true;

  if (view === 'stat') {
    const items = await allVisible(type, mine, cache);
    const field = type.fields.find((one) => one.key === props.field && one.type === 'number');
    const value = field ? items.reduce((sum, one) => sum + (Number(sourceOf(one)?.data[field.key]) || 0), 0) : items.length;
    return { personal: true, stat: { value: String(Math.round(value * 100) / 100) } };
  }
  if (view === 'chart') {
    const items = await allVisible(type, mine, cache);
    const key = String(props.groupBy || 'month');
    const counts = new Map<string, number>();
    for (const one of items.reverse()) {
      const label = key === 'month' ? one.date.replace(/^\d{1,2}[./]/, '') : textOf(one, key) || '–';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return { personal: true, chart: [...counts].slice(-24).map(([label, value]) => ({ label, value })) };
  }

  const columns = (list(props.columns).length ? list(props.columns) : ['title']).flatMap((key) => columnOf(type, key) ?? []);
  const query = context.query ?? {};
  const [, sortKey, direction] = /^([a-z][a-z0-9_]*):(asc|desc)$/.exec(query.dt_sort ?? '') ?? [];
  const sorted = columns.find((column) => column.key === sortKey);
  const search = props.search === false ? '' : (query.dt_q ?? '').trim().slice(0, 100);
  const limit = Math.min(100, Math.max(1, Number(props.limit) || 20));
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const result = await runQuery(type, {
    query: loopQuerySchema.parse({
      type: type.slug, mine, limit, pagination: 'numbers',
      sortBy: sorted ? (sorted.key === 'date' ? 'createdAt' : sorted.key) : 'createdAt',
      sortOrder: sorted ? direction : 'desc',
    }),
    page, text: search,
  }, cache);

  const href = (changes: Record<string, string>) => `?${new URLSearchParams({
    ...(search && { dt_q: search }), ...(sorted && { dt_sort: `${sorted.key}:${direction}` }), ...changes,
  })}`;
  const linkPath = localPath(props.linkPath);
  return {
    personal: true,
    table: {
      columns: columns.map((column) => ({
        key: column.key, label: column.label,
        ...((SHOWN.includes(column.key) || column.field) && {
          sortHref: href({ dt_sort: `${column.key}:${sorted?.key === column.key && direction === 'asc' ? 'desc' : 'asc'}` }),
        }),
        ...(sorted?.key === column.key && { sorted: direction as 'asc' | 'desc' }),
      })),
      rows: result.items.map((one) => ({
        id: one.id,
        href: linkPath ? `${linkPath}?entry=${one.id}` : one.url,
        cells: columns.map((column) => textOf(one, column.key)),
      })),
      ...(props.search !== false && { search }),
      page: result.page,
      totalPages: result.totalPages,
      ...(result.page > 1 && { previous: href({ page: String(result.page - 1) }) }),
      ...(result.page < result.totalPages && { next: href({ page: String(result.page + 1) }) }),
    },
  };
}
