// The starter layouts: the list, what they ask for, and that each one is a valid page

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { StarterSummary } from '@pagepress/types';
import { starterContent } from '../lib/starters/index.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

const API = '/pp-admin/api';
let app: FastifyInstance;
let owner: TestSession;
let viewer: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
  viewer = await loginAs(app, 'viewer');
});

afterAll(async () => { await app.close(); });

const list = async (): Promise<StarterSummary[]> => (await app.inject({ url: `${API}/starters` })).json().data.starters;

describe('starter layouts', () => {
  it('has six pages and about twenty sections, each with a name of its own', async () => {
    const starters = await list();
    expect(new Set(starters.map((s) => s.id)).size).toBe(starters.length);
    expect(starters.filter((s) => s.kind === 'page')).toHaveLength(6);
    expect(starters.filter((s) => s.kind === 'section').length).toBeGreaterThanOrEqual(20);
    expect(starters.find((s) => s.id === 'company')!.variables).toEqual(['company_name', 'phone', 'email', 'address']);
  });

  it('can each be saved as a page and shown', async () => {
    for (const starter of await list()) {
      const response = await app.inject({ method: 'POST', url: `${API}/starters/${starter.id}/content`, cookies: owner.cookies, payload: {} });
      const { kind, content } = response.json().data;
      expect(JSON.stringify(content), starter.id).not.toMatch(/\{\{(company_name|phone|email|address)\}\}/);
      if (kind === 'page') {
        const created = await app.inject({
          method: 'POST', url: `${API}/pages`, cookies: owner.cookies,
          payload: { title: starter.name, slug: `starter-${starter.id}`, contentJson: content, published: true },
        });
        expect(created.statusCode, `${starter.id} ${created.body}`).toBe(201);
        const site = await app.inject({ url: `/starter-${starter.id}` });
        expect(site.body, starter.id).not.toContain('data-pp-block-error');
        expect(site.body, starter.id).not.toContain('unknown block');
      }
      const preview = await app.inject({ url: `${API}/starters/${starter.id}/preview` });
      expect(preview.statusCode, starter.id).toBe(200);
      expect(preview.body, starter.id).not.toContain('data-pp-block-error');
    }
  });

  it('writes the values as text, never as markup', () => {
    const { content } = starterContent('hero-split', { company_name: '<img src=x onerror=alert(1)> {{phone}}', phone: '123' })!;
    const json = JSON.stringify(content);
    const nodes = Object.values((content as { nodes: Record<string, { props: { htmlContent?: string } }> }).nodes);
    for (const node of nodes) expect(node.props.htmlContent ?? '').not.toContain('<img');
    // A value does not bring in another variable
    expect(json).toContain('{{phone}}');
  });

  it('refuses unknown names, unknown variables and those who may not add content', async () => {
    const post = (url: string, payload: object, session?: TestSession) =>
      app.inject({ method: 'POST', url: `${API}/starters/${url}/content`, payload, cookies: session?.cookies });
    expect((await post('nothing', {}, owner)).statusCode).toBe(404);
    expect((await post('company', { variables: { other: 'x' } }, owner)).statusCode).toBe(400);
    expect((await post('company', {})).statusCode).toBe(401);
    // A viewer may read templates, and nothing is stored here
    expect((await post('company', {}, viewer)).statusCode).toBe(200);
    expect((await app.inject({ url: `${API}/starters/..%2F/preview` })).statusCode).toBeGreaterThanOrEqual(400);
  });

  it('serves its own pictures', async () => {
    const picture = await app.inject({ url: '/pp-starter/landscape.svg' });
    expect(picture.statusCode).toBe(200);
    expect(picture.headers['content-type']).toContain('image/svg+xml');
    expect(picture.headers['content-security-policy']).toContain('sandbox');
    expect((await app.inject({ url: '/pp-starter/constructor.svg' })).statusCode).toBe(404);
  });
});
