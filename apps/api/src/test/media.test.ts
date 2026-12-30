// The media library: upload, storing and versions of photos, the API, and the public page that shows them

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { existsSync } from 'fs';
import * as path from 'path';
import { eq } from 'drizzle-orm';
import sharp, { type Sharp } from 'sharp';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db, getUploadsDir } from '../lib/db.js';
import { media, pages, pageRevisions } from '../lib/schema.js';
import { saveSettings } from '../lib/settings-service.js';
import { normalizeStoredData } from '../lib/normalize-data.js';
import { mediaByUrl } from '../lib/media-library.js';

let app: FastifyInstance;
let admin: TestSession;
let viewer: TestSession;

const api = '/pp-admin/api';
const BOUNDARY = '----pagepress-media-test';

type Part =
  | { name: string; value: string }
  | { name: string; filename: string; type: string; data: Buffer };

/** A multipart body, as a browser sends it */
function multipart(parts: Part[]): { payload: Buffer; headers: Record<string, string> } {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${BOUNDARY}\r\n`));
    if ('value' in part) {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value}\r\n`));
    } else {
      chunks.push(Buffer.from(
        `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\nContent-Type: ${part.type}\r\n\r\n`,
      ));
      chunks.push(part.data, Buffer.from('\r\n'));
    }
  }
  chunks.push(Buffer.from(`--${BOUNDARY}--\r\n`));
  return { payload: Buffer.concat(chunks), headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` } };
}

async function jpeg(width: number, height: number, extra?: (image: Sharp) => Sharp): Promise<Buffer> {
  const image = sharp({ create: { width, height, channels: 3, background: '#3366aa' } });
  return (extra ? extra(image) : image).jpeg({ quality: 80 }).toBuffer();
}

function pdf(size = 200): Buffer {
  return Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(size, 0x20)]);
}

async function upload(
  session: TestSession,
  file: { name: string; type: string; data: Buffer },
  fields: Record<string, string> = {},
) {
  const body = multipart([
    ...Object.entries(fields).map(([name, value]) => ({ name, value })),
    { name: 'file', filename: file.name, type: file.type, data: file.data },
  ]);
  return app.inject({ method: 'POST', url: `${api}/media`, cookies: session.cookies, ...body });
}

async function uploadPhoto(width: number, height: number, fields: Record<string, string> = {}) {
  const response = await upload(admin, { name: 'photo.jpg', type: 'image/jpeg', data: await jpeg(width, height) }, fields);
  expect(response.statusCode).toBe(201);
  return response.json().data.media as {
    id: string; filename: string; url: string; width: number; height: number; variants: Array<{ width: number; filename: string }>;
  };
}

async function list(query = '', session = admin) {
  const response = await app.inject({ url: `${api}/media${query ? `?${query}` : ''}`, cookies: session.cookies });
  expect(response.statusCode).toBe(200);
  return response.json().data as { media: Array<{ id: string; kind: string; altText: string | null }>; pagination: { total: number } };
}

/** Publishes a page with the given elements, and returns its public HTML */
async function publishPage(slug: string, elements: Record<string, unknown>, nodes: string[] = Object.keys(elements)) {
  const response = await app.inject({
    method: 'POST', url: `${api}/pages`, cookies: admin.cookies,
    payload: {
      title: slug, slug, published: true,
      contentJson: { ROOT: node('Container', {}, nodes, null), ...elements },
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json().data.page.id as string;
}

function node(type: string, props: Record<string, unknown>, nodes: string[] = [], parent: string | null = 'ROOT') {
  return { type: { resolvedName: type }, props, nodes, linkedNodes: {}, parent, isCanvas: type === 'Container', displayName: type, custom: {}, hidden: false };
}

beforeAll(async () => {
  app = await createTestApp();
  admin = await loginAs(app, 'admin');
  viewer = await loginAs(app, 'viewer');
});

afterAll(async () => {
  await saveSettings({ mediaMaxUploadMb: 10, mediaAllowedKinds: ['image', 'video', 'audio', 'document'] });
  await app.close();
});

describe('storing files', () => {
  it('stores a photo under an address without the domain, with WebP versions below its width', async () => {
    const photo = await uploadPhoto(4000, 3000);

    expect(photo.url).toBe(`/uploads/${photo.filename}`);
    expect(photo.width).toBe(4000);
    expect(photo.height).toBe(3000);
    expect(photo.variants.map((variant) => variant.width)).toEqual([400, 800, 1200, 1920]);
    for (const variant of photo.variants) {
      expect(variant.filename.endsWith('.webp')).toBe(true);
      expect(existsSync(path.join(getUploadsDir(), variant.filename))).toBe(true);
    }
    expect(existsSync(path.join(getUploadsDir(), photo.filename))).toBe(true);
  });

  it('makes no version wider than the original, and none for a small photo', async () => {
    const small = await uploadPhoto(900, 600);
    expect(small.variants.map((variant) => variant.width)).toEqual([400, 800]);
    const tiny = await uploadPhoto(300, 200);
    expect(tiny.variants).toEqual([]);
  });

  it('removes location data, and applies the rotation before it is stored', async () => {
    const data = await jpeg(300, 200, (image) => image
      .withExifMerge({ IFD0: { Copyright: 'private', GPSLatitude: '1/1' } })
      .withMetadata({ orientation: 6 }));
    const response = await upload(admin, { name: 'turned.jpg', type: 'image/jpeg', data });
    expect(response.statusCode).toBe(201);
    const stored = response.json().data.media as { filename: string; width: number; height: number };

    // Turned a quarter: the 300 x 200 photo is shown 200 wide and 300 high
    expect([stored.width, stored.height]).toEqual([200, 300]);
    const meta = await sharp(path.join(getUploadsDir(), stored.filename)).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
  });

  it('refuses a photo with more pixels than the limit, and a damaged image', async () => {
    const huge = await jpeg(7000, 6000);
    const refused = await upload(admin, { name: 'huge.jpg', type: 'image/jpeg', data: huge });
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toMatch(/pixels/);

    const damaged = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
    const broken = await upload(admin, { name: 'broken.jpg', type: 'image/jpeg', data: damaged });
    expect(broken.statusCode).toBe(400);
  });

  it('keeps the title and alternative text sent with the upload', async () => {
    const photo = await uploadPhoto(200, 100, { title: 'Harbour', altText: 'Boats in the harbour' });
    const response = await app.inject({ url: `${api}/media/${photo.id}`, cookies: admin.cookies });
    expect(response.json().data.media).toMatchObject({ title: 'Harbour', altText: 'Boats in the harbour' });
  });

  it('refuses a file the content of which is not a supported type, whatever its name says', async () => {
    const response = await upload(admin, { name: 'photo.png', type: 'image/png', data: Buffer.from('not a picture') });
    expect(response.statusCode).toBe(400);
  });

  it('applies the size limit and the allowed kinds from the settings', async () => {
    await saveSettings({ mediaMaxUploadMb: 1 });
    const big = await upload(admin, { name: 'big.pdf', type: 'application/pdf', data: pdf(1.2 * 1024 * 1024) });
    expect(big.statusCode).toBe(400);
    expect(big.json().error).toMatch(/too large/);

    await saveSettings({ mediaMaxUploadMb: 10, mediaAllowedKinds: ['image'] });
    const notAllowed = await upload(admin, { name: 'doc.pdf', type: 'application/pdf', data: pdf() });
    expect(notAllowed.statusCode).toBe(400);
    expect(notAllowed.json().error).toMatch(/not allowed/);

    await saveSettings({ mediaAllowedKinds: ['image', 'video', 'audio', 'document'] });
  });
});

describe('listing', () => {
  it('filters by kind, and the total is the number of files of that kind', async () => {
    const before = {
      all: (await list()).pagination.total,
      images: (await list('kind=image')).pagination.total,
      documents: (await list('kind=document')).pagination.total,
    };
    expect((await upload(admin, { name: 'manual.pdf', type: 'application/pdf', data: pdf() })).statusCode).toBe(201);
    await uploadPhoto(120, 80);

    expect((await list()).pagination.total).toBe(before.all + 2);
    expect((await list('kind=image')).pagination.total).toBe(before.images + 1);
    const documents = await list('kind=document');
    expect(documents.pagination.total).toBe(before.documents + 1);
    expect(documents.media.every((item) => item.kind === 'document')).toBe(true);
  });

  it('pages through the files with the total of all of them', async () => {
    const page = await list('kind=image&limit=1&page=2');
    expect(page.media).toHaveLength(1);
    expect(page.pagination.total).toBeGreaterThan(2);
  });

  it('finds files by their name or their alternative text, and lists images without alternative text', async () => {
    const photo = await uploadPhoto(160, 90, { title: 'Quarterly chart', altText: '' });
    const found = await list('search=quarterly');
    expect(found.media.map((item) => item.id)).toContain(photo.id);

    const missing = await list('kind=image&altMissing=true');
    expect(missing.media.map((item) => item.id)).toContain(photo.id);
    expect(missing.media.every((item) => item.kind === 'image' && !item.altText)).toBe(true);
  });

  it('files in folders: moves a file, and keeps it when its folder is deleted', async () => {
    const created = await app.inject({
      method: 'POST', url: `${api}/media/folders`, cookies: admin.cookies, payload: { name: 'Logos' },
    });
    expect(created.statusCode).toBe(201);
    const folderId = created.json().data.folder.id as string;

    const photo = await uploadPhoto(100, 100);
    const moved = await app.inject({
      method: 'PUT', url: `${api}/media/${photo.id}`, cookies: admin.cookies, payload: { folderId },
    });
    expect(moved.json().data.media.folderId).toBe(folderId);
    expect((await list(`folder=${folderId}`)).media.map((item) => item.id)).toEqual([photo.id]);

    expect((await app.inject({ method: 'DELETE', url: `${api}/media/folders/${folderId}`, cookies: admin.cookies })).statusCode).toBe(200);
    const after = await app.inject({ url: `${api}/media/${photo.id}`, cookies: admin.cookies });
    expect(after.json().data.media.folderId).toBeNull();
  });

  it('refuses a folder that does not exist, and fields the API does not know', async () => {
    const photo = await uploadPhoto(100, 100);
    const unknownFolder = await app.inject({
      method: 'PUT', url: `${api}/media/${photo.id}`, cookies: admin.cookies, payload: { folderId: 'missing' },
    });
    expect(unknownFolder.statusCode).toBe(400);

    const unknownField = await app.inject({
      method: 'PUT', url: `${api}/media/${photo.id}`, cookies: admin.cookies, payload: { filename: 'other.jpg' },
    });
    expect(unknownField.statusCode).toBe(400);
  });

  it('needs media.read to list the library', async () => {
    const reader = await app.inject({ url: `${api}/media`, cookies: viewer.cookies });
    expect(reader.statusCode).toBe(200);
    const anonymous = await app.inject({ url: `${api}/media` });
    expect(anonymous.statusCode).toBe(401);
  });
});

describe('replacing and deleting', () => {
  it('replaces a photo under the same address, and refuses a file of another type', async () => {
    const photo = await uploadPhoto(500, 400);

    const replaced = await app.inject({
      method: 'POST',
      url: `${api}/media/${photo.id}/replace`,
      cookies: admin.cookies,
      ...multipart([{ name: 'file', filename: 'new.jpg', type: 'image/jpeg', data: await jpeg(1600, 1200) }]),
    });
    expect(replaced.statusCode).toBe(200);
    const after = replaced.json().data.media as { url: string; width: number; variants: Array<{ width: number }> };
    expect(after.url).toBe(photo.url);
    expect(after.width).toBe(1600);
    expect(after.variants.map((variant) => variant.width)).toEqual([400, 800, 1200]);

    const otherType = await app.inject({
      method: 'POST',
      url: `${api}/media/${photo.id}/replace`,
      cookies: admin.cookies,
      ...multipart([{ name: 'file', filename: 'x.png', type: 'image/png', data: await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).png().toBuffer() }]),
    });
    expect(otherType.statusCode).toBe(400);
    const unchanged = await app.inject({ url: `${api}/media/${photo.id}`, cookies: admin.cookies });
    expect(unchanged.json().data.media.width).toBe(1600);
  });

  it('refuses to delete a file that a page uses, names the page, and deletes it when forced', async () => {
    const photo = await uploadPhoto(300, 200);
    const pageId = await publishPage('used-photo', {
      hero: node('Image', { src: photo.url, alt: 'Hero', width: 'full' }),
    }, ['hero']);

    const usage = await app.inject({ url: `${api}/media/${photo.id}/usage`, cookies: admin.cookies });
    expect(usage.json().data.usage).toEqual([
      expect.objectContaining({ type: 'page', id: pageId, name: 'used-photo', state: 'published' }),
    ]);

    const refused = await app.inject({ method: 'DELETE', url: `${api}/media/${photo.id}`, cookies: admin.cookies });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().details.usage).toEqual([expect.objectContaining({ type: 'page', name: 'used-photo' })]);
    expect(existsSync(path.join(getUploadsDir(), photo.filename))).toBe(true);

    const forced = await app.inject({ method: 'DELETE', url: `${api}/media/${photo.id}?force=true`, cookies: admin.cookies });
    expect(forced.statusCode).toBe(200);
    expect(existsSync(path.join(getUploadsDir(), photo.filename))).toBe(false);
    for (const variant of photo.variants) {
      expect(existsSync(path.join(getUploadsDir(), variant.filename))).toBe(false);
    }
    await db.delete(pages).where(eq(pages.id, pageId));
  });

  it('deletes an unused file without asking', async () => {
    const photo = await uploadPhoto(100, 50);
    expect((await app.inject({ method: 'DELETE', url: `${api}/media/${photo.id}`, cookies: admin.cookies })).statusCode).toBe(200);
    expect((await app.inject({ url: `${api}/media/${photo.id}`, cookies: admin.cookies })).statusCode).toBe(404);
  });
});

describe('the public page', () => {
  it('serves a 4000 px photo with versions for a phone, and sizes and dimensions that stop the page jumping', async () => {
    const photo = await uploadPhoto(4000, 3000, { altText: 'The harbour at dusk' });
    await publishPage('phone-photo', {
      hero: node('Image', { src: photo.url, alt: '', width: 'full' }),
    }, ['hero']);

    const html = (await app.inject({ url: '/phone-photo' })).body;
    const img = /<img [^>]*src="\/uploads\/[^"]+"[^>]*>/.exec(html)?.[0] ?? '';
    expect(img).toContain('width="4000" height="3000"');
    expect(img).toContain('sizes="100vw"');
    // A phone takes the smallest version that is at least as wide as its screen
    const srcset = /srcset="([^"]+)"/.exec(img)?.[1] ?? '';
    expect(srcset).toContain(' 800w');
    expect(srcset).toContain(` ${photo.url} 4000w`);
    // The alternative text of the library is used because the element has none
    expect(img).toContain('alt="The harbour at dusk"');
  });

  it('keeps the addresses of uploads when the site address changes', async () => {
    const photo = await uploadPhoto(800, 600);
    await publishPage('moved-site', { hero: node('Image', { src: photo.url, alt: 'Moved', width: 'full' }) }, ['hero']);
    await saveSettings({ siteUrl: 'https://new-domain.example' });
    try {
      const html = (await app.inject({ url: '/moved-site' })).body;
      expect(html).toContain(`src="${photo.url}"`);
      expect(html).not.toContain('new-domain.example/uploads');
    } finally {
      await saveSettings({ siteUrl: '' });
    }
  });

  it('loads the first image at once and the others lazily', async () => {
    const photo = await uploadPhoto(800, 600);
    await publishPage('two-photos', {
      first: node('Image', { src: photo.url, alt: 'First', width: 'full' }),
      second: node('Image', { src: photo.url, alt: 'Second', width: 'full' }),
    }, ['first', 'second']);

    const html = (await app.inject({ url: '/two-photos' })).body;
    const [first, second] = html.match(/<img [^>]*>/g) ?? [];
    expect(first).toContain('fetchpriority="high"');
    expect(first).not.toContain('loading="lazy"');
    expect(second).toContain('loading="lazy"');
  });

  it('keeps the focus of a cropped photo as its object position', async () => {
    const photo = await uploadPhoto(800, 600);
    const response = await app.inject({
      method: 'PUT', url: `${api}/media/${photo.id}`, cookies: admin.cookies, payload: { focalPoint: { x: 20, y: 80 } },
    });
    expect(response.statusCode).toBe(200);
    await publishPage('focused-photo', { hero: node('Image', { src: photo.url, alt: 'Focus', width: 'full' }) }, ['hero']);
    const html = (await app.inject({ url: '/focused-photo' })).body;
    expect(html).toContain('object-position: 20% 80%');
  });
});

describe('addresses saved before this version', () => {
  it('turns the absolute address of an upload into the address on this site, and keeps the old page as a revision', async () => {
    const id = 'legacy-photo-id';
    await db.insert(media).values({
      id,
      filename: 'legacy-photo.jpg',
      originalName: 'legacy.jpg',
      url: 'http://localhost:3000/uploads/legacy-photo.jpg',
      mimeType: 'image/jpeg',
      size: 10,
      uploadedBy: admin.user.id,
    });
    const pageId = await publishPage('legacy-page', {
      hero: node('Image', { src: 'http://localhost:3000/uploads/legacy-photo.jpg', alt: 'Old', width: 'full' }),
      other: node('Image', { src: 'http://localhost:3000/uploads/legacy-photo.jpg.bak', alt: 'Not ours', width: 'full' }),
    }, ['hero', 'other']);

    const oldRevisions = async () => (await db.select().from(pageRevisions).where(eq(pageRevisions.pageId, pageId)))
      .filter((revision) => JSON.stringify(revision.contentJson).includes('http://localhost:3000/uploads/legacy-photo.jpg"'));
    const before = (await oldRevisions()).length;

    await normalizeStoredData(db);

    const row = await db.query.media.findFirst({ where: eq(media.id, id) });
    expect(row?.url).toBe('/uploads/legacy-photo.jpg');
    const page = await db.query.pages.findFirst({ where: eq(pages.id, pageId) });
    const content = JSON.stringify(page?.contentJson);
    expect(content).toContain('"src":"/uploads/legacy-photo.jpg"');
    // A `.bak` name is a different file, so its address is left alone
    expect(content).toContain('http://localhost:3000/uploads/legacy-photo.jpg.bak');

    // The change is kept as a revision that still has the old address, so it can be restored
    expect((await oldRevisions()).length).toBe(before + 1);

    expect(mediaByUrl('/uploads/legacy-photo.jpg')?.id).toBe(id);
    await db.delete(pages).where(eq(pages.id, pageId));
    await db.delete(media).where(eq(media.id, id));
  });
});
