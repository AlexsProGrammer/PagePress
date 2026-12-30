// The theme on the public site

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { DEFAULT_THEME, colorRef, followThemeDefaults, upgradeStoredTheme } from '@pagepress/types';
import { db } from '../lib/db.js';
import { themeSettings } from '../lib/schema.js';
import { parseFontCss } from '../lib/fonts.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

let app: FastifyInstance;
let admin: TestSession;
let editor: TestSession;
let slug: string;

const api = '/pp-admin/api';

function node(type: string, props: Record<string, unknown>, nodes: string[] = [], parent: string | null = 'ROOT') {
  return { type: { resolvedName: type }, props, nodes, linkedNodes: {}, parent, isCanvas: type === 'Container', displayName: type, custom: {}, hidden: false };
}

async function page(): Promise<string> {
  return (await app.inject({ url: `/${slug}` })).body;
}

function putTheme(payload: Record<string, unknown>, session = admin) {
  return app.inject({ method: 'PUT', url: `${api}/theme`, cookies: session.cookies, payload });
}

beforeAll(async () => {
  app = await createTestApp();
  admin = await loginAs(app, 'admin');
  editor = await loginAs(app, 'viewer');
  slug = 'themed';

  const response = await app.inject({
    method: 'POST', url: `${api}/pages`, cookies: admin.cookies,
    payload: {
      title: 'Themed', slug, published: true,
      contentJson: {
        ROOT: node('Container', {}, ['linked', 'own', 'head'], null),
        linked: node('Button', { text: 'Linked', backgroundColor: colorRef('primary') }),
        own: node('Button', { text: 'Own', backgroundColor: '#ff0000' }),
        head: node('Heading', {
          text: 'Title', level: 1,
          breakpointStyling: { tablet: { typography: { textAlign: 'center' } } },
        }),
      },
    },
  });
  expect(response.statusCode).toBe(201);
});

afterAll(async () => {
  await app.close();
});

describe('theme on the public site', () => {
  it('outputs the theme before the blocks, and follows a new primary colour', async () => {
    const before = await page();
    expect(before).toContain('--pp-color-primary: #3b82f6;');
    expect(before).toContain('background-color: var(--pp-color-primary);');
    expect(before.indexOf('--pp-color-primary:')).toBeLessThan(before.indexOf('#pp-linked'));

    const colors = DEFAULT_THEME.colors.map((c) => (c.id === 'primary' ? { ...c, value: '#00aa00' } : c));
    expect((await putTheme({ colors })).statusCode).toBe(200);

    const after = await page();
    expect(after).toContain('--pp-color-primary: #00aa00;');
    // An element with its own colour keeps it
    expect(after).toMatch(/#pp-own \{[^}]*background-color: #ff0000;/);
  });

  it('gives element styles no specificity', async () => {
    expect(await page()).toContain(':where(h1) {');
    expect(await page()).not.toMatch(/^h1 \{/m);
  });

  it('uses changed breakpoint widths in the media queries', async () => {
    const breakpoints = DEFAULT_THEME.breakpoints.map((bp) => (bp.id === 'tablet' ? { ...bp, maxWidth: 1100 } : bp));
    expect((await putTheme({ breakpoints })).statusCode).toBe(200);
    expect(await page()).toContain('@media (max-width: 1100px)');
  });

  it('asks no other domain for a file', async () => {
    const html = await page();
    expect(html).not.toMatch(/(src|href)="https?:\/\//);
    expect(html).not.toMatch(/url\(\s*["']?(https?:)?\/\//);
  });

  it('refuses values that leave their declaration or load a file, and unknown keys', async () => {
    const color = (value: string) => ({ colors: [{ id: 'primary', name: 'P', value, category: 'primary' }] });
    expect((await putTheme(color('red; } body { display: none'))).statusCode).toBe(400);
    expect((await putTheme(color('url(https://example.com/a.png)'))).statusCode).toBe(400);
    expect((await putTheme({ fonts: [] })).statusCode).toBe(400);
    expect((await putTheme({ unknown: 1 })).statusCode).toBe(400);
  });

  it('needs theme.update', async () => {
    expect((await putTheme({ spacing: { base: 5 } }, editor)).statusCode).toBe(403);
    const response = await app.inject({
      method: 'POST', url: `${api}/theme/fonts/google`, cookies: editor.cookies, payload: { family: 'Inter', weights: [400] },
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('uploaded fonts', () => {
  function upload(content: Buffer, family = 'My Font') {
    const boundary = 'x-boundary';
    const field = (name: string, value: string) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const head = field('family', family) + field('weight', '400') + field('style', 'normal')
      + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.woff2"\r\nContent-Type: font/woff2\r\n\r\n`;
    return app.inject({
      method: 'POST', url: `${api}/theme/fonts/upload`, cookies: admin.cookies,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([Buffer.from(head), content, Buffer.from(`\r\n--${boundary}--\r\n`)]),
    });
  }

  const woff2 = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60)]);

  it('are served from this server, preloaded as the text font, and removed again', async () => {
    const response = await upload(woff2);
    expect(response.statusCode).toBe(201);
    const [font] = response.json().data.settings.fonts;
    const file: string = font.files[0].file;

    await putTheme({ typography: { fontFamily: { heading: 'My Font', body: 'My Font' } } });
    const html = await page();
    expect(html).toContain(`<link rel="preload" href="/fonts/${file}" as="font" type="font/woff2" crossorigin />`);
    expect(html).toContain('font-display: swap;');
    expect(html).toContain('--pp-font-body: "My Font", system-ui');
    expect((await app.inject({ url: `/fonts/${file}` })).statusCode).toBe(200);

    const removed = await app.inject({ method: 'DELETE', url: `${api}/theme/fonts/${font.id}`, cookies: admin.cookies });
    expect(removed.json().data.settings.fonts).toEqual([]);
    expect((await app.inject({ url: `/fonts/${file}` })).statusCode).toBe(404);
  });

  it('must be WOFF2 files with a plain name', async () => {
    expect((await upload(Buffer.from('<html>'.repeat(20)))).statusCode).toBe(400);
    expect((await upload(woff2, 'a"; } x {')).statusCode).toBe(400);
  });

  it('takes only the latin files of Google, from Google', () => {
    const face = (subset: string, url: string) => `/* ${subset} */\n@font-face {\n  font-style: normal;\n  font-weight: 400;\n  src: url(${url}) format('woff2');\n  unicode-range: U+0000-00FF;\n}\n`;
    const faces = parseFontCss(
      face('cyrillic', 'https://fonts.gstatic.com/a.woff2')
      + face('latin', 'https://fonts.gstatic.com/b.woff2')
      + face('latin-ext', 'https://evil.example/c.woff2'),
    );
    expect(faces).toEqual([{ url: 'https://fonts.gstatic.com/b.woff2', weight: '400', style: 'normal', unicodeRange: 'U+0000-00FF' }]);
  });
});

describe('stored themes of earlier versions', () => {
  const old = {
    typography: { headingSizes: { h1: { desktop: '3rem' }, h2: { desktop: '2.25rem' }, h3: { desktop: '1.875rem' }, h4: { desktop: '1.5rem' }, h5: { desktop: '1.25rem' }, h6: { desktop: '1rem' } } },
    elements: {
      button: { fontSize: '14px', borderRadius: '6px', padding: '12px 24px' },
      link: { color: '#ff00ff', hoverColor: '#2563eb', textDecoration: 'none' },
    },
    breakpoints: [
      { id: 'desktop', label: 'Desktop', minWidth: 1024, maxWidth: null },
      { id: 'tablet', label: 'Tablet', minWidth: 768, maxWidth: 1023 },
      { id: 'mobileLandscape', label: 'Mobile Landscape', minWidth: 480, maxWidth: 700 },
      { id: 'mobilePortrait', label: 'Mobile Portrait', minWidth: 0, maxWidth: 479 },
    ],
  };

  it('replaces untouched defaults and keeps changed values, once', () => {
    const upgraded = upgradeStoredTheme(old)!;
    expect(upgraded).toMatchObject({
      version: 2,
      typography: { headingSizes: DEFAULT_THEME.typography.headingSizes },
      elements: { button: DEFAULT_THEME.elements.button, link: { color: '#ff00ff' } },
    });
    expect((upgraded.breakpoints as Array<{ id: string; maxWidth: number }>).map((b) => [b.id, b.maxWidth]))
      .toEqual([['desktop', null], ['tablet', 1023], ['mobile', 700], ['mobilePortrait', 479]]);
    expect(upgradeStoredTheme(upgraded)).toBeUndefined();
  });

  it('is converted at start', async () => {
    await db.update(themeSettings).set({ settings: old }).where(eq(themeSettings.id, 'default'));
    const { normalizeStoredData } = await import('../lib/normalize-data.js');
    await normalizeStoredData(db);

    const [row] = await db.select().from(themeSettings);
    expect(row!.settings).toMatchObject({ version: 2 });
    expect(JSON.stringify(row!.settings)).not.toContain('mobileLandscape');
  });

  it('lets old block defaults follow the theme only when asked', () => {
    const content = { head: node('Heading', { color: '#000000', text: 'A' }), own: node('Heading', { color: '#111111' }) };
    const result = followThemeDefaults(content);
    expect(result.changed).toBe(1);
    expect(result.content.head.props).toEqual({ text: 'A' });
    expect(result.content.own.props).toEqual({ color: '#111111' });
  });
});
