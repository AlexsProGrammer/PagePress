// The import of a WordPress file, run as a job. Everything that is made is written down with the ID it
// had in WordPress, so that a second run, or the next part of a long one, makes nothing twice.
// The file and the addresses in it are untrusted: pictures are fetched only from public addresses

import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { and, eq, isNull } from 'drizzle-orm';
import { contentPermission, isMenuUrl, isReservedAddress, menuSaveSchema, type ContentType, type FieldDefinition, type Permission } from '@pagepress/types';
import { db, getUploadsDir } from '../db.js';
import { contentTypes, entries, importRefs, imports, media, pageRevisions, pages, redirects, taxonomies, terms, users, type ImportRow } from '../schema.js';
import { addJob, defineJob } from '../jobs.js';
import { resolveRole } from '../permissions.js';
import { download } from '../webhook.js';
import { detectFileType } from '../file-type.js';
import { newBaseName, storeUpload } from '../media-files.js';
import { refreshMediaCache } from '../media-library.js';
import { getSettings } from '../settings-service.js';
import { getType } from '../content-types.js';
import { createEntry, getEntry } from '../entries.js';
import { loadAddressRows, planAddresses, runBatch } from '../page-paths.js';
import { createMenu, saveMenu } from '../menus.js';
import { generateSlug, generateUniqueSlug, isValidSlug } from '../slug.js';
import { assertValidTree } from '../content-tree.js';
import { env } from '../env.js';
import { badRequest } from '../errors.js';
import { mediaKindOf } from '@pagepress/types';
import type { PageActor } from '../page-service.js';
import { parseWxr, type Wxr, type WxrItem } from './wxr.js';
import { pieceDocument, piecesOf, type Piece } from './content.js';

const JOB = 'import.wordpress';
export const MAX_WXR_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 2000;
/** After this time the job hands over to the next one */
const SLICE_MS = 60_000;

/** Replaced in tests */
export const fetcher = { download };

const folder = () => path.join(path.dirname(path.resolve(env.DATABASE_URL.replace('file:', ''))), 'imports');
const fileOf = (id: string) => path.join(folder(), `${id}.xml`);

export async function startWordpressImport(userId: string, fileName: string, data: Buffer): Promise<string> {
  if (data.length > MAX_WXR_BYTES) throw badRequest('The file is too large');
  parseWxr(data.toString('utf8'));
  const [active] = await db.select({ id: imports.id }).from(imports).where(eq(imports.status, 'running'));
  if (active) throw badRequest('An import is running. Wait until it is done');
  const id = randomUUID();
  await fs.mkdir(folder(), { recursive: true });
  await fs.writeFile(fileOf(id), data);
  await db.insert(imports).values({ id, fileName: fileName.slice(0, 200), status: 'running', report: { created: {}, skipped: 0, notes: [] }, createdBy: userId, createdAt: new Date() });
  await addJob(JOB, { importId: id });
  return id;
}

export async function listImports() {
  const rows = await db.select().from(imports);
  return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 20)
    .map(({ createdBy: _by, createdAt, ...row }) => ({ ...row, createdAt: createdAt.toISOString() }));
}

interface Run {
  actor: PageActor;
  source: string;
  wxr: Wxr;
  report: ImportRow['report'];
  /** `<kind>:<external ID>` to the ID here */
  refs: Map<string, string>;
  note: (text: string) => void;
  made: (kind: string) => void;
}

const may = (run: Run, permission: string) => run.actor.permissions.includes(permission as Permission);

async function remember(run: Run, kind: string, externalId: string, localId: string): Promise<void> {
  run.refs.set(`${kind}:${externalId}`, localId);
  await db.insert(importRefs).values({ source: run.source, kind, externalId, localId })
    .onConflictDoUpdate({ target: [importRefs.source, importRefs.kind, importRefs.externalId], set: { localId } });
}

/** What an earlier run made, if it still exists. Deleted things are made again */
async function known(run: Run, kind: 'page' | 'post' | 'media', externalId: string): Promise<string | null> {
  const id = run.refs.get(`${kind}:${externalId}`);
  if (!id) return null;
  const table = kind === 'page' ? pages : kind === 'post' ? entries : media;
  const [row] = await db.select({ id: table.id }).from(table).where(eq(table.id, id));
  return row ? id : null;
}

const httpUrl = (value: string) => /^https?:\/\/[^\s"'<>]+$/i.test(value);

/** The file of a resized copy, such as `photo-300x200.jpg`, is the one of the picture itself */
const original = (url: string) => url.replace(/-\d+x\d+(\.[a-z0-9]+)(\?.*)?$/i, '$1');

/** Fetch a picture once. Null when it cannot be had, and the old address stays */
async function picture(run: Run, address: string, alt = ''): Promise<string | null> {
  if (!httpUrl(address)) return null;
  const attached = run.wxr.items.find((item) => item.attachmentUrl === original(address));
  const url = attached ? attached.attachmentUrl : address;
  const existing = await known(run, 'media', url);
  if (existing) {
    const [row] = await db.select({ url: media.url }).from(media).where(eq(media.id, existing));
    return row!.url;
  }
  if (!may(run, 'media.create')) return null;
  if ((run.report.created.media ?? 0) >= MAX_FILES) {
    run.note(`Only ${MAX_FILES} files are downloaded`);
    return null;
  }
  const { mediaMaxUploadMb, mediaAllowedKinds } = await getSettings();
  try {
    const data = await fetcher.download(url, mediaMaxUploadMb * 1024 * 1024);
    const type = detectFileType(data.subarray(0, 64 * 1024));
    const kind = type && mediaKindOf(type.mime);
    if (!type || !kind || !mediaAllowedKinds.includes(kind)) throw new Error('This kind of file is not allowed');
    const dir = getUploadsDir();
    const temp = path.join(dir, `.upload-${randomUUID()}.part`);
    await fs.writeFile(temp, data);
    const stored = await storeUpload({ temp, type, base: newBaseName(), dir });
    const id = randomUUID();
    let name = 'image';
    try { name = decodeURIComponent(path.basename(new URL(url).pathname)).slice(0, 200) || name; } catch { /* a name that cannot be read */ }
    await db.insert(media).values({
      id, filename: stored.filename, originalName: name, title: attached?.title.slice(0, 200) || null,
      altText: (attached?.meta.get('_wp_attachment_image_alt') || alt).slice(0, 500) || null, url: `/uploads/${stored.filename}`,
      mimeType: stored.mimeType, size: stored.size, width: stored.width, height: stored.height, variants: stored.variants,
      uploadedBy: run.actor.id, createdAt: new Date(),
    });
    await remember(run, 'media', url, id);
    run.made('media');
    return `/uploads/${stored.filename}`;
  } catch (error) {
    run.note(`Not downloaded: ${url.slice(0, 200)} (${error instanceof Error ? error.message : 'error'})`);
    return null;
  }
}

/** The document of an item, with its pictures downloaded */
async function document(run: Run, item: WxrItem): Promise<Record<string, unknown>> {
  const pieces: Piece[] = [];
  for (const piece of piecesOf(item.content, item.meta)) {
    if (piece.kind === 'image') {
      const local = await picture(run, piece.src, piece.alt);
      if (local) pieces.push({ ...piece, src: local });
      else if (httpUrl(piece.src)) pieces.push(piece);
    } else {
      let html = piece.html;
      for (const [match, src] of [...html.matchAll(/<img[^>]*\ssrc="(https?:\/\/[^"]+)"/g)].map((found) => [found[0], found[1]!] as const)) {
        const local = await picture(run, src);
        if (local) html = html.replace(match, match.replace(src, local));
      }
      pieces.push({ ...piece, html });
    }
  }
  const result = pieceDocument(pieces);
  assertValidTree(result);
  return result;
}

const dateOf = (item: WxrItem) => {
  const date = new Date(`${item.date.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) || date.getFullYear() < 1980 ? new Date() : date;
};

/** Only what was public there is public here. Password protected and private things stay drafts */
const isPublic = (item: WxrItem) => item.status === 'publish' && !item.password;

const slugOf = (item: WxrItem) => {
  let slug = item.slug;
  try { slug = decodeURIComponent(slug); } catch { /* keep it */ }
  return isValidSlug(slug) ? slug : generateSlug(slug || item.title) || `wp-${item.id}`;
};

/** The old address leads to the new one */
async function redirectFrom(item: WxrItem, to: string | null): Promise<void> {
  if (!to || !isPublic(item)) return;
  let from: string;
  try { from = new URL(item.link).pathname.replace(/\/+$/, ''); } catch { return; }
  if (!from || from === to || !/^(?:\/[\w.~%-]+)+$/.test(from) || isReservedAddress(from)) return;
  for (const table of [pages, entries]) {
    const [taken] = await db.select({ id: table.id }).from(table).where(eq(table.path, from));
    if (taken) return;
  }
  await db.insert(redirects).values({ id: randomUUID(), fromPath: from, toPath: to, status: 301, createdAt: new Date(), updatedAt: new Date() }).onConflictDoNothing();
}

async function importPage(run: Run, item: WxrItem): Promise<void> {
  if (await known(run, 'page', item.id)) return void run.report.skipped++;
  const contentJson = await document(run, item);
  const title = item.title.slice(0, 255) || 'Untitled';
  const slug = await generateUniqueSlug(slugOf(item));
  const published = isPublic(item) && may(run, 'pages.publish');
  const parentRef = run.refs.get(`page:${item.parent}`);
  const rows = await loadAddressRows();
  const parentId = rows.some((row) => row.id === parentRef && row.type === 'page') ? parentRef! : null;
  const id = randomUUID();
  const date = dateOf(item);
  const plan = await planAddresses([...rows, { id, slug, parentId, type: 'page', published, path: null }]);
  await runBatch([
    db.insert(pages).values({ id, title, slug, parentId, contentJson, published, type: 'page', publishedAt: published ? date : null, authorId: run.actor.id, createdAt: date, updatedAt: new Date() }),
    ...plan.statements,
    ...(published ? [db.insert(pageRevisions).values({ id: randomUUID(), pageId: id, contentJson, title, kind: 'import', createdBy: run.actor.id, createdAt: new Date() })] : []),
    db.insert(importRefs).values({ source: run.source, kind: 'page', externalId: item.id, localId: id })
      .onConflictDoUpdate({ target: [importRefs.source, importRefs.kind, importRefs.externalId], set: { localId: id } }),
  ]);
  run.refs.set(`page:${item.id}`, id);
  run.made('pages');
  await redirectFrom(item, plan.changes.find((change) => change.id === id)?.to ?? null);
}

const fieldKey = (key: string) => `wp_${key.toLowerCase().replace(/[^a-z0-9_]+/g, '_')}`.slice(0, 40);
const MAX_FIELDS = 30;

/** Categories, tags and custom fields need the post type to have them */
async function preparePostType(run: Run): Promise<ContentType> {
  let type = await getType('post');
  const posts = run.wxr.items.filter((item) => item.type === 'post');
  const names = [...new Set(posts.flatMap((item) => [...item.meta.keys()].filter((key) => !key.startsWith('_'))))];
  if (!may(run, 'types.manage')) {
    if (names.length > 0 || run.wxr.terms.length > 0) run.note('Categories, tags and custom fields need the permission types.manage');
    return type;
  }
  const fields: FieldDefinition[] = [...type.fields];
  for (const name of names) {
    const key = fieldKey(name);
    if (fields.some((field) => field.key === key)) continue;
    if (fields.length >= MAX_FIELDS) {
      run.note(`Only ${MAX_FIELDS} fields are made. Other custom fields were left out`);
      break;
    }
    fields.push({ id: randomUUID(), key, type: 'longtext', label: name.slice(0, 100) });
  }
  const wanted = run.wxr.terms.length > 0 ? ['category', 'tag'] : [];
  for (const slug of wanted) {
    await db.insert(taxonomies).values({ id: randomUUID(), slug, name: slug === 'category' ? 'Categories' : 'Tags' }).onConflictDoNothing();
    const [taxonomy] = await db.select().from(taxonomies).where(eq(taxonomies.slug, slug));
    const list = run.wxr.terms.filter((term) => term.kind === slug);
    for (const term of list) {
      await db.insert(terms).values({ id: randomUUID(), taxonomyId: taxonomy!.id, name: term.name.slice(0, 200), slug: generateSlug(term.slug) || `term-${randomUUID().slice(0, 8)}` }).onConflictDoNothing();
    }
    // Then the levels, once all are there
    for (const term of list.filter((one) => one.parent)) {
      const [parent] = await db.select({ id: terms.id }).from(terms).where(and(eq(terms.taxonomyId, taxonomy!.id), eq(terms.slug, generateSlug(term.parent))));
      if (parent) await db.update(terms).set({ parentId: parent.id }).where(and(eq(terms.taxonomyId, taxonomy!.id), eq(terms.slug, generateSlug(term.slug))));
    }
  }
  const settings = { ...type.settings, taxonomies: [...new Set([...type.settings.taxonomies, ...wanted])] };
  await db.update(contentTypes).set({ fields, settings, updatedAt: new Date() }).where(eq(contentTypes.id, type.id));
  type = { ...type, fields, settings };
  return type;
}

async function importPost(run: Run, type: ContentType, item: WxrItem): Promise<void> {
  if (await known(run, 'post', item.id)) return void run.report.skipped++;
  const title = item.title.slice(0, 255) || 'Untitled';
  const slug = slugOf(item);
  const [same] = await db.select({ id: entries.id, title: entries.title }).from(entries)
    .where(and(eq(entries.typeId, type.id), eq(entries.slug, slug), isNull(entries.deletedAt)));
  const contentJson = await document(run, item);
  const assigned: string[] = [];
  for (const term of item.terms) {
    const taxonomy = term.domain === 'post_tag' ? 'tag' : term.domain;
    if (!type.settings.taxonomies.includes(taxonomy)) continue;
    const [found] = await db.select({ id: terms.id }).from(terms).innerJoin(taxonomies, eq(taxonomies.id, terms.taxonomyId))
      .where(and(eq(taxonomies.slug, taxonomy), eq(terms.slug, generateSlug(term.slug))));
    if (found) assigned.push(found.id);
  }
  const data = Object.fromEntries([...item.meta].flatMap(([key, value]) =>
    (!key.startsWith('_') && value && type.fields.some((field) => field.key === fieldKey(key) && field.type === 'longtext') ? [[fieldKey(key), value.slice(0, 100_000)]] : [])));
  const published = isPublic(item) && may(run, contentPermission('post', 'publish'));
  const entry = await createEntry(run.actor, type, { title, slug: same ? undefined : slug, data, contentJson, published, termIds: assigned });
  await remember(run, 'post', item.id, entry.id);
  const date = dateOf(item);
  await db.update(entries).set({ createdAt: date, ...(published && { publishedAt: date }) }).where(eq(entries.id, entry.id));
  run.made('posts');
  await redirectFrom(item, (await getEntry(entry.id)).path);
}

async function importMenus(run: Run): Promise<void> {
  const items = run.wxr.items.filter((item) => item.type === 'nav_menu_item' && item.status === 'publish');
  if (items.length === 0) return;
  if (!may(run, 'menus.update')) return run.note('Menus need the permission menus.update');
  const [homeUrl] = [run.wxr.siteUrl.replace(/\/+$/, '')];
  for (const [slug, name] of run.wxr.menus) {
    if (run.refs.has(`menu:${slug}`)) continue;
    const own = items.filter((item) => item.terms.some((term) => term.domain === 'nav_menu' && term.slug === slug)).sort((a, b) => a.order - b.order);
    const build = (parent: string, depth: number): unknown[] => own.filter((item) => (item.meta.get('_menu_item_menu_item_parent') || '0') === parent).flatMap((item) => {
      const kind = item.meta.get('_menu_item_type');
      const object = item.meta.get('_menu_item_object_id') ?? '';
      const children = depth < 3 ? build(item.id, depth + 1) : [];
      const label = item.title.slice(0, 200);
      const page = run.refs.get(`page:${object}`);
      const post = run.refs.get(`post:${object}`);
      if (kind === 'post_type' && (page || post)) return [{ type: page ? 'page' : 'entry', targetId: page ?? post, label, children }];
      let url = item.meta.get('_menu_item_url') ?? '';
      if (homeUrl && url.startsWith(homeUrl)) url = url.slice(homeUrl.length) || '/';
      if (url && isMenuUrl(url)) return [{ type: 'url', url, label: label || url, children }];
      return children.length > 0 || label ? [{ type: 'heading', label: label || 'Menu', children }] : [];
    });
    const parsed = menuSaveSchema.safeParse({ name: name.slice(0, 100) || 'Menu', items: build('0', 1) });
    if (!parsed.success) {
      run.note(`The menu "${name}" could not be read`);
      continue;
    }
    const id = await createMenu(parsed.data.name);
    await saveMenu(id, parsed.data);
    await remember(run, 'menu', slug, id);
    run.made('menus');
  }
}

/** Parents before their pages */
function byDepth(items: WxrItem[]): WxrItem[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const depth = (item: WxrItem) => {
    let steps = 0;
    for (let one = byId.get(item.parent); one && steps < 50; one = byId.get(one.parent)) steps++;
    return steps;
  };
  return [...items].sort((a, b) => depth(a) - depth(b) || a.order - b.order);
}

export async function runImport(importId: string, sliceMs = SLICE_MS): Promise<void> {
  const [row] = await db.select().from(imports).where(eq(imports.id, importId));
  if (!row || row.status !== 'running') return;
  const [user] = await db.select().from(users).where(eq(users.id, row.createdBy));
  if (!user) return;
  const actor = { ...user, ...await resolveRole(user) } as PageActor;
  for (const needed of ['site.transfer', 'pages.create', contentPermission('post', 'create')]) {
    if (!actor.permissions.includes(needed as Permission)) throw badRequest(`Missing permission: ${needed}`);
  }
  const wxr = parseWxr(await fs.readFile(fileOf(importId), 'utf8'));
  const source = `wp:${wxr.siteUrl.slice(0, 300)}`;
  const report = row.report;
  const run: Run = {
    actor, source, wxr, report,
    refs: new Map((await db.select().from(importRefs).where(eq(importRefs.source, source))).map((ref) => [`${ref.kind}:${ref.externalId}`, ref.localId])),
    note: (text) => { if (report.notes.length < 100 && !report.notes.includes(text)) report.notes.push(text); },
    made: (kind) => { report.created[kind] = (report.created[kind] ?? 0) + 1; },
  };

  const wanted = (type: string) => wxr.items.filter((item) => item.type === type && !['trash', 'auto-draft'].includes(item.status));
  const work = [...wanted('attachment'), ...byDepth(wanted('page')), ...wanted('post')];
  const type = await preparePostType(run);
  if (wxr.authors.size > 0) run.note('Authors are not made into accounts. Everything belongs to you');

  const started = Date.now();
  const save = (done: number, status: ImportRow['status'] = 'running') =>
    db.update(imports).set({ done, total: work.length, report, status }).where(eq(imports.id, importId));
  let done = row.done;
  for (; done < work.length; done++) {
    const item = work[done]!;
    try {
      if (item.type === 'attachment') {
        if (await known(run, 'media', item.attachmentUrl)) report.skipped++;
        else await picture(run, item.attachmentUrl);
      } else if (item.type === 'page') await importPage(run, item);
      else await importPost(run, type, item);
    } catch (error) {
      run.note(`"${item.title.slice(0, 100)}" was not imported: ${error instanceof Error ? error.message.slice(0, 200) : 'error'}`);
    }
    if (Date.now() - started >= sliceMs && done + 1 < work.length) {
      await save(done + 1);
      await refreshMediaCache();
      await addJob(JOB, { importId });
      return;
    }
    if (done % 10 === 9) await save(done + 1);
  }
  await importMenus(run);
  await refreshMediaCache();
  await save(done, 'done');
  await fs.rm(fileOf(importId), { force: true });
}

export function defineImportJob(): void {
  defineJob(JOB, {
    handler: (payload) => runImport((payload as { importId: string }).importId),
    onFailed: async (payload, error) => {
      const { importId } = payload as { importId: string };
      const [row] = await db.select().from(imports).where(eq(imports.id, importId));
      if (row) await db.update(imports).set({ status: 'failed', report: { ...row.report, notes: [...row.report.notes, error] } }).where(eq(imports.id, importId));
      await fs.rm(fileOf(importId), { force: true });
    },
  });
}
