// Style classes: the API, and what the public site writes for them

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

let app: FastifyInstance;
let admin: TestSession;
let editor: TestSession;

const api = '/pp-admin/api';

function node(type: string, props: Record<string, unknown>, nodes: string[] = [], parent: string | null = 'ROOT') {
  return { type: { resolvedName: type }, props, nodes, linkedNodes: {}, parent, isCanvas: type === 'Container', displayName: type, custom: {}, hidden: false };
}

function classRequest(method: string, url: string, payload: Record<string, unknown> | undefined, session = admin) {
  return app.inject({ method: method as 'GET', url: `${api}/style-classes${url}`, cookies: session.cookies, payload: payload as never });
}

async function createClass(name: string, styling: Record<string, unknown> = { advancedStyling: { layout: { display: 'flex' } } }) {
  const response = await classRequest('POST', '', { name, label: name, styling });
  expect(response.statusCode).toBe(201);
  return response.json().data.styleClass as { id: string; name: string };
}

async function publishPage(slug: string, elements: Record<string, unknown>) {
  const response = await app.inject({
    method: 'POST', url: `${api}/pages`, cookies: admin.cookies,
    payload: { title: slug, slug, published: true, contentJson: { ROOT: node('Container', {}, Object.keys(elements), null), ...elements } },
  });
  expect(response.statusCode).toBe(201);
}

async function html(slug: string): Promise<string> {
  return (await app.inject({ url: `/${slug}` })).body;
}

beforeAll(async () => {
  app = await createTestApp();
  admin = await loginAs(app, 'admin');
  editor = await loginAs(app, 'viewer');
});

afterAll(async () => {
  await app.close();
});

describe('style classes API', () => {
  it('creates a class, and refuses a duplicate name or a name that is not a class name', async () => {
    const created = await createClass('card-one');
    expect(created.name).toBe('card-one');

    expect((await classRequest('POST', '', { name: 'card-one' })).statusCode).toBe(409);
    expect((await classRequest('POST', '', { name: 'Card One' })).statusCode).toBe(400);
    expect((await classRequest('POST', '', { name: '1st' })).statusCode).toBe(400);
  });

  it('refuses styling that could leave its declaration', async () => {
    const response = await classRequest('POST', '', {
      name: 'unsafe-one',
      styling: { advancedStyling: { typography: { color: 'red} body { display: none' } } },
    });
    expect(response.statusCode).toBe(400);
  });

  it('refuses unknown fields and breakpoints', async () => {
    expect((await classRequest('POST', '', { name: 'strict-one', extra: true })).statusCode).toBe(400);
    expect((await classRequest('POST', '', { name: 'bp-one', styling: { breakpointStyling: { watch: {} } } })).statusCode).toBe(400);
  });

  it('lets someone with only theme.read read classes, and not change them', async () => {
    expect((await classRequest('POST', '', { name: 'by-editor' }, editor)).statusCode).toBe(403);
    expect((await classRequest('GET', '', undefined, editor)).statusCode).toBe(200);
  });

  it('lists classes by name', async () => {
    const list = await classRequest('GET', '', undefined);
    expect(list.statusCode).toBe(200);
    expect(list.json().data.styleClasses.map((c: { name: string }) => c.name)).toContain('card-one');
  });
});

describe('style classes on the public site', () => {
  it('writes the CSS of a class used on the page, after the theme, and the class name in the HTML', async () => {
    const card = await createClass('card-used', { advancedStyling: { background: { type: 'color', color: '#123456' } } });
    await publishPage('class-used', {
      box: node('Div', { metadata: { elementId: 'box-one', appliedClasses: [card.id] } }),
    });

    const page = await html('class-used');
    expect(page).toContain('class="card-used"');
    expect(page).toContain('.card-used {\n  background-color: #123456;\n}');
    expect(page.indexOf('--pp-color-primary:')).toBeLessThan(page.indexOf('.card-used {'));
  });

  it('lets an element value beat its class, and a class beat the theme', async () => {
    const card = await createClass('card-beats', { advancedStyling: { background: { type: 'color', color: '#111111' } } });
    await publishPage('beats', {
      box: node('Div', {
        metadata: { elementId: 'box-beats', appliedClasses: [card.id] },
        advancedStyling: { background: { type: 'color', color: '#222222' } },
      }),
    });

    const page = await html('beats');
    // The element's own rule is written for its ID, which is more specific than a class
    expect(page).toMatch(/#box-beats \{[^}]*background-color: #222222;/);
    expect(page).toContain('.card-beats {\n  background-color: #111111;\n}');
    // The theme is written with zero specificity, so the class wins over it
    expect(page).toContain(':where(');
  });

  it('writes no CSS for a class that no element on the page applies', async () => {
    await createClass('card-unused');
    await publishPage('class-unused', { box: node('Div', { metadata: { elementId: 'box-two' } }) });
    expect(await html('class-unused')).not.toContain('.card-unused');
  });

  it('keeps every element when a class is renamed, because elements store the ID', async () => {
    const card = await createClass('card-old');
    await publishPage('class-renamed', { box: node('Div', { metadata: { elementId: 'box-three', appliedClasses: [card.id] } }) });

    const renamed = await classRequest('PUT', `/${card.id}`, { name: 'card-new' });
    expect(renamed.statusCode).toBe(200);

    const page = await html('class-renamed');
    expect(page).toContain('class="card-new"');
    expect(page).toContain('.card-new {');
    expect(page).not.toContain('card-old');
  });

  it('keeps the element and drops the class when the class is deleted', async () => {
    const card = await createClass('card-gone');
    await publishPage('class-deleted', { box: node('Div', { metadata: { elementId: 'box-four', appliedClasses: [card.id] } }) });

    expect((await classRequest('DELETE', `/${card.id}`, undefined)).statusCode).toBe(200);

    const page = await html('class-deleted');
    expect(page).toContain('id="box-four"');
    expect(page).not.toContain('card-gone');
  });

  it('still shows a name from before the classes were stored, without any CSS', async () => {
    await publishPage('class-legacy', { box: node('Div', { metadata: { elementId: 'box-five', appliedClasses: ['old-name'] } }) });
    expect(await html('class-legacy')).toContain('class="old-name"');
  });

  it('hides an element on the devices switched off under "Visible on"', async () => {
    await publishPage('visible-on', {
      box: node('Div', { metadata: { elementId: 'hidden-phone', hiddenOn: ['mobile'] } }),
    });
    expect(await html('visible-on')).toContain('@media (max-width: 768px) {\n#hidden-phone {\n  display: none !important;');
  });
});

describe('style class usage and import', () => {
  it('counts the elements that apply a class', async () => {
    const card = await createClass('card-counted');
    await publishPage('counted', {
      one: node('Div', { metadata: { elementId: 'counted-one', appliedClasses: [card.id] } }),
      two: node('Div', { metadata: { elementId: 'counted-two', appliedClasses: [card.id, card.id] } }),
    });

    const response = await classRequest('GET', `/${card.id}/usage`, undefined);
    const usage = response.json().data.usage as { total: number; pages: Array<{ title: string; count: number }> };
    expect(usage.total).toBeGreaterThanOrEqual(3);
    expect(usage.pages.find((p) => p.title === 'counted')?.count).toBe(3);
  });

  it('imports classes from a browser, skipping and reporting the names that exist', async () => {
    await createClass('already-here');
    const response = await classRequest('POST', '/import', {
      classes: [
        { name: 'already-here', label: 'Again' },
        { name: 'from-browser', label: 'From browser', category: 'layout', styling: { advancedStyling: { layout: { gap: '8px' } } } },
      ],
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().data).toMatchObject({ count: 1, skipped: ['already-here'] });

    const list = await classRequest('GET', '', undefined);
    expect(list.json().data.styleClasses.map((c: { name: string }) => c.name)).toContain('from-browser');
  });

  it('refuses an import with the same name twice', async () => {
    const response = await classRequest('POST', '/import', { classes: [{ name: 'twice' }, { name: 'twice' }] });
    expect(response.statusCode).toBe(400);
  });
});
