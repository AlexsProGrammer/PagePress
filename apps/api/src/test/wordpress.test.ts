import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import * as schema from '../lib/schema.js';
import { fetcher } from '../lib/wordpress/import.js';
import { runDueJobs } from '../lib/jobs.js';
import { unserialize } from '../lib/wordpress/php.js';
import { piecesOf } from '../lib/wordpress/content.js';

let app: FastifyInstance;
let admin: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  app.log.level = 'error';
  admin = await loginAs(app, 'super_admin');
});
afterEach(() => vi.restoreAllMocks());

const cdata = (value: string) => `<![CDATA[${value}]]>`;
const meta = (key: string, value: string) => `<wp:postmeta><wp:meta_key>${cdata(key)}</wp:meta_key><wp:meta_value>${cdata(value)}</wp:meta_value></wp:postmeta>`;
function item(id: number, type: string, slug: string, content = '', extra = '', status = 'publish') {
  return `<item><title>${type} ${id}</title><link>https://old.example/2020/${slug}/</link><dc:creator>${cdata('ann')}</dc:creator>
<content:encoded>${cdata(content)}</content:encoded><wp:post_id>${id}</wp:post_id><wp:post_date_gmt>2020-03-04 05:06:07</wp:post_date_gmt>
<wp:post_name>${slug}</wp:post_name><wp:status>${status}</wp:status><wp:post_type>${type}</wp:post_type>${extra}</item>`;
}

function wxr(): string {
  const posts = Array.from({ length: 200 }, (_, i) => item(100 + i, 'post', `news-${i}`,
    `<!-- wp:heading --><h2>Part ${i}</h2><!-- /wp:heading -->\n<!-- wp:paragraph --><p>Hello <strong>world</strong></p><!-- /wp:paragraph -->
<!-- wp:image --><figure><img src="https://old.example/up/photo-300x200.png" alt="A photo"/></figure><!-- /wp:image --><script>bad()</script>`,
    `<category domain="category" nicename="news">News</category><category domain="post_tag" nicename="hot">Hot</category>${meta('mood', 'good')}`));
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="x" xmlns:wp="y" xmlns:dc="z"><channel><link>https://old.example</link>
<wp:wxr_version>1.2</wp:wxr_version><wp:base_site_url>https://old.example</wp:base_site_url>
<wp:author><wp:author_login>ann</wp:author_login><wp:author_email>ann@old.example</wp:author_email></wp:author>
<wp:category><wp:category_nicename>news</wp:category_nicename><wp:cat_name>${cdata('News')}</wp:cat_name></wp:category>
<wp:tag><wp:tag_slug>hot</wp:tag_slug><wp:tag_name>${cdata('Hot')}</wp:tag_name></wp:tag>
<wp:term><wp:term_taxonomy>nav_menu</wp:term_taxonomy><wp:term_slug>main</wp:term_slug><wp:term_name>${cdata('Main')}</wp:term_name></wp:term>
${item(1, 'attachment', 'photo', '', '<wp:attachment_url>https://old.example/up/photo.png</wp:attachment_url>', 'inherit')}
${item(3, 'page', 'team', '<p>Team</p>', '<wp:post_parent>2</wp:post_parent>')}
${item(2, 'page', 'company', 'First line\n\nSecond line')}
${item(4, 'page', 'secret', '<p>s</p>', '<wp:post_password>x</wp:post_password>')}
${posts.join('')}
${item(5, 'nav_menu_item', 'm1', '', `<category domain="nav_menu" nicename="main">Main</category>${meta('_menu_item_type', 'post_type')}${meta('_menu_item_object_id', '2')}`)}
</channel></rss>`;
}

const upload = (xml: string, session = admin) => app.inject({
  method: 'POST', url: '/pp-admin/api/transfer/wordpress', cookies: session.cookies,
  headers: { 'content-type': 'multipart/form-data; boundary=b' },
  payload: Buffer.from(`--b\r\nContent-Disposition: form-data; name="file"; filename="wp.xml"\r\n\r\n${xml}\r\n--b--\r\n`),
});

async function finish() {
  for (let i = 0; i < 20; i++) {
    await runDueJobs();
    const { imports } = (await app.inject({ url: '/pp-admin/api/transfer/wordpress', cookies: admin.cookies })).json().data;
    if (imports[0].status !== 'running') return imports[0];
  }
  throw new Error('The import did not finish');
}

describe('WordPress import', () => {
  it('imports 200 posts, and nothing twice when run again', async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000000' } }).png().toBuffer();
    const download = vi.spyOn(fetcher, 'download').mockResolvedValue(png);

    const started = await upload(wxr());
    expect(started.statusCode, started.body).toBe(202);
    const first = await finish();
    expect(first).toMatchObject({ status: 'done', report: { created: { posts: 200, pages: 3, media: 1, menus: 1 } } });
    expect(download).toHaveBeenCalledTimes(1);

    const posts = await db.select().from(schema.entries);
    expect(posts).toHaveLength(200);
    const post = posts.find((one) => one.slug === 'news-7')!;
    expect(post.data).toEqual({ wp_mood: 'good' });
    expect(post.createdAt.getUTCFullYear()).toBe(2020);
    const content = JSON.stringify(post.contentJson);
    expect(content).toContain('Part 7');
    expect(content).toContain('/uploads/');
    expect(content).not.toContain('bad()');
    expect(await db.select().from(schema.entryTerms)).toHaveLength(400);
    const paths = Object.fromEntries((await db.select().from(schema.pages)).map((page) => [page.slug, page]));
    expect(paths.team!.path).toBe('/company/team');
    expect(paths.secret!.published).toBe(false);
    const redirect = await db.select().from(schema.redirects).where(eq(schema.redirects.fromPath, '/2020/news-7'));
    expect(redirect[0]!.toPath).toBe('/blog/news-7');
    expect((await app.inject({ url: '/blog/news-7' })).body).toContain('Part 7');

    await upload(wxr());
    const second = await finish();
    expect(second.report.created).toEqual({});
    expect(await db.select().from(schema.entries)).toHaveLength(200);
    expect(await db.select().from(schema.pages)).toHaveLength(3);
    expect(await db.select().from(schema.media)).toHaveLength(1);
    expect(await db.select().from(schema.menus)).toHaveLength(1);
  }, 120_000);

  it('refuses other files and people without the permission', async () => {
    expect((await upload('<html></html>')).statusCode).toBe(400);
    expect((await upload(wxr(), await loginAs(app, 'editor'))).statusCode).toBe(403);
  });

  it('reads Elementor and Bricks as headings, texts and pictures', () => {
    const elementor = piecesOf('', new Map([['_elementor_data', JSON.stringify([{ elements: [
      { widgetType: 'heading', settings: { title: 'Big', header_size: 'h1' } }, { widgetType: 'image', settings: { image: { url: 'https://x.test/a.png' } } },
    ] }])]]));
    expect(elementor).toEqual([{ kind: 'heading', level: 1, html: 'Big' }, { kind: 'image', src: 'https://x.test/a.png', alt: '' }]);
    const bricks = 'a:1:{i:0;a:2:{s:4:"name";s:7:"heading";s:8:"settings";a:1:{s:4:"text";s:6:"Grüße";}}}'.replace('s:6:"Grüße"', 's:7:"Grüße"');
    expect(piecesOf('', new Map([['_bricks_page_content_2', bricks]]))).toEqual([{ kind: 'heading', level: 2, html: 'Grüße' }]);
    expect(() => unserialize('O:8:"stdClass":0:{}')).toThrow();
  });
});
