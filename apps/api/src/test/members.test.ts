// Visitor accounts: they never reach the admin, one member never reaches the data of another, and what
// a member may write is decided by the rules of the type. No email leaves the machine: it is captured

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance, InjectOptions, RouteOptions } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app.js';
import { db, initializeDatabase } from '../lib/db.js';
import { emailLog, entries, members } from '../lib/schema.js';
import { runDueJobs } from '../lib/jobs.js';
import { formToken } from '../lib/form-token.js';
import { MEMBER_COOKIE } from '../lib/members.js';
import { SESSION_COOKIE_NAME } from '../lib/session-cookie.js';
import { loginAs, type TestSession } from './helpers.js';

const API = '/pp-admin/api';
const ORIGIN = 'http://localhost:80';
const PASSWORD = 'Member-Password-1';

let app: FastifyInstance;
let admin: TestSession;
const routes: RouteOptions[] = [];
let staffGroup: string;

interface Member {
  id: string;
  email: string;
  cookies: Record<string, string>;
  csrf: string;
}
let alice: Member;
let bob: Member;

async function adminRequest(method: NonNullable<InjectOptions['method']>, url: string, payload?: object) {
  const response = await app.inject({ method, url: `${API}${url}`, cookies: admin.cookies, ...(payload ? { payload } : {}) });
  expect(response.statusCode, `${method} ${url} ${response.body}`).toBeLessThan(300);
  return response.json().data;
}

/** A change as the browser sends it from a form of the site */
function post(url: string, values: Record<string, string>, member?: Member, options: { csrf?: boolean; origin?: string | null } = {}) {
  const body = new URLSearchParams({ ...values, ...(member && options.csrf !== false && { _csrf: member.csrf }) });
  return app.inject({
    method: 'POST', url, payload: body.toString(), cookies: member?.cookies ?? {},
    headers: {
      'content-type': 'application/x-www-form-urlencoded', accept: 'application/json',
      ...(options.origin !== null && { origin: options.origin ?? ORIGIN }),
    },
  });
}

const get = (url: string, member?: Member) => app.inject({ method: 'GET', url, cookies: member?.cookies ?? {} });

/** The last link a captured email held */
async function mailedLink(to: string): Promise<string> {
  await runDueJobs();
  await runDueJobs();
  const rows = await db.select().from(emailLog).where(eq(emailLog.recipient, to));
  const links = rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).flatMap((row) => row.text?.match(/\/pp-account\/\S+/g) ?? []);
  expect(links.length, `no link was sent to ${to}`).toBeGreaterThan(0);
  return links.at(-1)!;
}

const tokenOf = (link: string) => new URL(link, ORIGIN).searchParams.get('token') ?? new URL(link, ORIGIN).searchParams.get('invite')!;

async function logInMember(email: string, password = PASSWORD): Promise<Member> {
  const response = await post('/pp-account/login', { email, password });
  expect(response.statusCode, response.body).toBe(200);
  const cookies = { [MEMBER_COOKIE]: response.cookies.find((cookie) => cookie.name === MEMBER_COOKIE)!.value };
  const profile = await app.inject({ method: 'GET', url: '/pp-account/profile', cookies });
  const csrf = /name="_csrf" value="([^"]+)"/.exec(profile.body)![1]!;
  const [row] = await db.select().from(members).where(eq(members.email, email));
  return { id: row!.id, email, cookies, csrf };
}

async function registerMember(name: string): Promise<Member> {
  const email = `${name}@example.test`;
  const response = await post('/pp-account/register', { name, email, password: PASSWORD });
  expect(response.statusCode, response.body).toBe(200);
  const confirmed = await post('/pp-account/confirm', { token: tokenOf(await mailedLink(email)) });
  expect(confirmed.statusCode, confirmed.body).toBeLessThan(400);
  return logInMember(email);
}

const node = (type: string, props: object, nodes: string[] = [], parent = 'ROOT') => ({
  type: { resolvedName: type }, props, parent, nodes, linkedNodes: {}, isCanvas: nodes.length > 0, displayName: type, custom: {}, hidden: false,
});

/** A page with these blocks */
const tree = (blocks: Array<[string, string, object]>) => ({
  ROOT: node('Container', {}, blocks.map(([id]) => id), ''),
  ...Object.fromEntries(blocks.map(([id, type, props]) => [id, node(type, props)])),
});

async function publishPage(slug: string, contentJson: object): Promise<string> {
  return (await adminRequest('POST', '/pages', { title: slug, slug, published: true, contentJson })).page.id;
}

async function ticket(member: Member, title: string, message: string): Promise<string> {
  const response = await post('/pp-account/entries/ticket', { title, message }, member);
  expect(response.statusCode, response.body).toBe(200);
  return response.json().data.entry.id;
}

beforeAll(async () => {
  await initializeDatabase();
  app = await buildApp({ onRoute: (route) => routes.push(route) });
  await app.ready();
  admin = await loginAs(app, 'super_admin');
  await adminRequest('PUT', '/members/settings', {
    registration: 'open', loginPath: '/pp-account/login', afterLoginPath: '/', profileFields: [
      { id: 'company', key: 'company', type: 'text', label: 'Company' },
    ],
  });
  staffGroup = (await adminRequest('POST', '/members/groups', { name: 'staff' })).group.id;
  await adminRequest('POST', '/content-types', {
    slug: 'ticket', name: 'Ticket',
    fields: [
      { id: 'f1', key: 'message', type: 'longtext', label: 'Message', required: true },
      { id: 'f2', key: 'status', type: 'select', label: 'Status', default: 'open', options: [{ value: 'open', label: 'Open' }, { value: 'done', label: 'Done' }] },
      { id: 'f3', key: 'answer', type: 'longtext', label: 'Answer' },
    ],
    settings: {
      public: true, basePath: '/tickets',
      access: {
        read: { who: 'owner' }, create: { who: 'members' }, update: { who: 'owner' }, delete: { who: 'owner' },
        writable: ['title', 'message'], publish: true, limitPerHour: 5,
      },
    },
  });
  alice = await registerMember('alice');
  bob = await registerMember('bob');
}, 60_000);

afterAll(async () => {
  await app.close();
});

describe('members and the admin', () => {
  it('answers 401 to a member on every admin route that needs a user', async () => {
    const open = new Set([
      'GET /health', 'GET /health/live', 'GET /health/ready', 'GET /code-runner', 'POST /auth/register', 'POST /auth/login',
      'GET /auth/setup-status', 'POST /auth/forgot-password', 'POST /auth/reset-password', 'POST /auth/confirm-email',
      'GET /invites/validate/:token', 'GET /settings/public', 'GET /plugin-assets/:id/client.css', 'GET /starters', 'GET /starters/:id/preview',
    ]);
    const table = routes.flatMap((route) => [route.method].flat()
      .filter((method) => method !== 'HEAD' && method !== 'OPTIONS' && route.url.startsWith(`${API}/`)
        // Unknown plugin routes: real ones are tried in shop-checkout.test.ts
        && !route.url.startsWith(`${API}/x/`))
      .map((method) => ({ method, url: route.url })))
      .filter(({ method, url }) => !open.has(`${method} ${url.slice(API.length).replace(/\/$/, '')}`));
    expect(table.length).toBeGreaterThan(150);

    // The cookie of a member, also under the name of the admin session, and its CSRF token
    const sneaky = { ...alice.cookies, [SESSION_COOKIE_NAME]: alice.cookies[MEMBER_COOKIE]! };
    for (const cookies of [alice.cookies, sneaky]) {
      const wrong: string[] = [];
      for (const { method, url } of table) {
        const response = await app.inject({
          method: method as 'GET', url: url.replace(/:\w+|\*/g, 'x'), cookies, headers: { 'x-pp-csrf': alice.csrf },
        });
        if (response.statusCode !== 401) wrong.push(`${method} ${url} ${response.statusCode}`);
      }
      expect(wrong).toEqual([]);
    }
  });

  it('does not make a member a user of the admin', async () => {
    const login = await app.inject({ method: 'POST', url: `${API}/auth/login`, payload: { identifier: alice.email, password: PASSWORD } });
    expect(login.statusCode).toBe(401);
  });
});

describe('accounts', () => {
  it('needs the confirmation before the login, and tells nothing about existing addresses', async () => {
    const fresh = await post('/pp-account/register', { name: 'carol', email: 'carol@example.test', password: PASSWORD });
    const again = await post('/pp-account/register', { name: 'mallory', email: alice.email, password: PASSWORD });
    expect(again.body).toBe(fresh.body);
    expect((await post('/pp-account/login', { email: 'carol@example.test', password: PASSWORD })).statusCode).toBe(401);
    const [row] = await db.select().from(members).where(eq(members.email, alice.email));
    expect(row!.name).toBe('alice');
  });

  it('refuses a change without CSRF token or from another site', async () => {
    expect((await post('/pp-account/profile', { name: 'eve' }, alice, { csrf: false })).statusCode).toBe(403);
    expect((await post('/pp-account/profile', { name: 'eve', _csrf: bob.csrf }, alice, { csrf: false })).statusCode).toBe(403);
    expect((await post('/pp-account/profile', { name: 'eve' }, alice, { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await post('/pp-account/login', { email: alice.email, password: PASSWORD }, undefined, { origin: null })).statusCode).toBe(403);
    expect((await post('/pp-account/profile', { name: 'alice', field_company: 'Acme' }, alice)).statusCode).toBe(200);
    expect((await db.select().from(members).where(eq(members.id, alice.id)))[0]!.profile).toEqual({ company: 'Acme' });
  });

  it('sets a new password with a link that works once', async () => {
    const dora = await registerMember('dora');
    expect((await post('/pp-account/forgot', { email: dora.email })).statusCode).toBe(200);
    // The same answer without an account
    expect((await post('/pp-account/forgot', { email: 'nobody@example.test' })).statusCode).toBe(200);
    const token = tokenOf(await mailedLink(dora.email));
    expect((await post('/pp-account/reset', { token, password: 'Another-Password-2' })).statusCode).toBeLessThan(400);
    expect((await post('/pp-account/reset', { token, password: 'Third-Password-3' })).statusCode).toBe(400);
    // Old sessions ended
    expect((await post('/pp-account/profile', { name: 'dora' }, dora)).statusCode).toBe(401);
    await logInMember(dora.email, 'Another-Password-2');
  });

  it('invites, waits for approval, blocks and closes registration', async () => {
    await adminRequest('PUT', '/members/settings', { registration: 'invite', loginPath: '/pp-account/login', afterLoginPath: '/', profileFields: [] });
    expect((await post('/pp-account/register', { name: 'x', email: 'x@example.test', password: PASSWORD })).statusCode).toBe(400);
    await adminRequest('POST', '/members/invite', { email: 'staff@example.test', groups: [staffGroup] });
    const invite = tokenOf(await mailedLink('staff@example.test'));
    expect((await post('/pp-account/register', { name: 'Sam', password: PASSWORD, invite })).statusCode).toBeLessThan(400);
    await logInMember('staff@example.test');

    await adminRequest('PUT', '/members/settings', { registration: 'approval', loginPath: '/pp-account/login', afterLoginPath: '/', profileFields: [] });
    await post('/pp-account/register', { name: 'erin', email: 'erin@example.test', password: PASSWORD });
    await post('/pp-account/confirm', { token: tokenOf(await mailedLink('erin@example.test')) });
    expect((await post('/pp-account/login', { email: 'erin@example.test', password: PASSWORD })).statusCode).toBe(401);
    const list = await adminRequest('GET', '/members?status=pending_approval');
    await adminRequest('PATCH', `/members/${list.members[0].id}`, { status: 'active' });
    const erin = await logInMember('erin@example.test');
    await adminRequest('PATCH', `/members/${erin.id}`, { status: 'blocked' });
    expect((await post('/pp-account/profile', { name: 'erin' }, erin)).statusCode).toBe(401);

    await adminRequest('PUT', '/members/settings', { registration: 'closed', loginPath: '/pp-account/login', afterLoginPath: '/', profileFields: [] });
    expect((await post('/pp-account/register', { name: 'x', email: 'y@example.test', password: PASSWORD })).statusCode).toBe(400);
    await adminRequest('PUT', '/members/settings', { registration: 'open', loginPath: '/pp-account/login', afterLoginPath: '/', profileFields: [] });
  });
});

describe('the tickets of two members', () => {
  let secret: string;
  let path: string;

  beforeAll(async () => {
    secret = await ticket(alice, 'Alice printer', 'alicesecret printer is broken');
    await ticket(bob, 'Bob screen', 'bobsecret screen is black');
    path = (await db.select().from(entries).where(eq(entries.id, secret)))[0]!.path!;
    await publishPage('mine', tree([
      ['table', 'DataTable', { type: 'ticket', columns: 'title,message,status' }],
      ['detail', 'DataDetail', { type: 'ticket' }],
      ['edit', 'EntryForm', { type: 'ticket', mode: 'edit' }],
      ['actions', 'EntryActions', { type: 'ticket', editPath: '/mine' }],
      ['stat', 'DataStat', { type: 'ticket' }],
      ['loop', 'QueryLoop', { type: 'ticket', mine: false }],
    ]));
  });

  it('sets the owner on the server', async () => {
    const [row] = await db.select().from(entries).where(eq(entries.id, secret));
    expect(row!.memberId).toBe(alice.id);
    expect(row!.published).toBe(true);
  });

  it('shows each member only their own, on pages', async () => {
    const own = await get(`/mine?entry=${secret}`, alice);
    expect(own.body).toContain('alicesecret');
    expect(own.body).not.toContain('bobsecret');
    expect(own.headers['cache-control']).toBe('private, no-store');
    for (const who of [bob, undefined]) {
      const other = await get(`/mine?entry=${secret}`, who);
      expect(other.body).not.toContain('alicesecret');
      expect(other.body).not.toContain('Alice printer');
    }
    expect((await get(`/mine?dt_q=alicesecret`, bob)).body).not.toContain('Alice printer');
    expect((await get(path, alice)).statusCode).toBe(200);
    expect((await get(path, bob)).statusCode).toBe(404);
    const anonymous = await get(path);
    expect(anonymous.statusCode).toBe(302);
    expect(anonymous.headers.location).toBe(`/pp-account/login?next=${encodeURIComponent(path)}`);
  });

  it('refuses reading, changing and deleting through the API with a guessed ID', async () => {
    expect((await get(`/pp-account/api/entries/ticket/${secret}`, bob)).statusCode).toBe(404);
    expect((await get(`/pp-account/api/entries/ticket/${secret}`)).statusCode).toBe(401);
    expect((await get('/pp-account/api/entries/ticket', bob)).body).not.toContain('alicesecret');
    expect((await post(`/pp-account/entries/ticket/${secret}`, { message: 'mine now' }, bob)).statusCode).toBe(404);
    expect((await post(`/pp-account/entries/ticket/${secret}/delete`, {}, bob)).statusCode).toBe(404);
    expect((await post(`/pp-account/entries/ticket/${secret}`, { message: 'x' })).statusCode).toBe(401);
    const [row] = await db.select().from(entries).where(eq(entries.id, secret));
    expect(row!.data.message).toBe('alicesecret printer is broken');
    expect(row!.deletedAt).toBeNull();
  });

  it('does not find them in search, sitemap or feeds', async () => {
    expect((await get('/search?q=alicesecret', bob)).body).not.toContain('Alice printer');
    expect((await get('/search?q=alicesecret')).body).not.toContain('Alice printer');
    expect((await get('/search?q=alicesecret', alice)).body).toContain('Alice printer');
    await adminRequest('PUT', '/settings', { siteUrl: 'https://example.test' });
    expect((await get('/sitemap.xml')).body).not.toContain('/tickets');
    expect((await get('/tickets')).statusCode).toBe(302);
    expect((await get('/tickets', bob)).body).not.toContain('Alice printer');
  });

  it('refuses fields that members may not write', async () => {
    const created = await post('/pp-account/entries/ticket', { title: 't', message: 'm', status: 'done' }, alice);
    expect(created.statusCode).toBe(403);
    for (const extra of [{ status: 'done' }, { answer: 'x' }, { memberId: bob.id }, { published: 'false' }, { access: 'x' }] as Array<Record<string, string>>) {
      expect((await post(`/pp-account/entries/ticket/${secret}`, extra, alice)).statusCode, JSON.stringify(extra)).toBe(403);
    }
    expect((await post(`/pp-account/entries/ticket/${secret}`, { message: 'alicesecret again' }, alice)).statusCode).toBe(200);
    const [row] = await db.select().from(entries).where(eq(entries.id, secret));
    expect(row!.data).toMatchObject({ message: 'alicesecret again', status: 'open' });
  });

  it('lets staff answer in the admin, and the member read it', async () => {
    const entry = (await adminRequest('GET', `/entries/${secret}`)).entry;
    await adminRequest('PUT', `/entries/${secret}`, { data: { ...entry.data, answer: 'Restart it', status: 'done' }, baseVersion: entry.version });
    await adminRequest('POST', `/entries/${secret}/publish`, {});
    expect((await get(`/mine?entry=${secret}`, alice)).body).toContain('Restart it');
    expect((await get(`/mine?entry=${secret}`, bob)).body).not.toContain('Restart it');
  });

  it('creates tickets from a form, with the owner set and extra fields ignored', async () => {
    const form = {
      ROOT: node('Container', {}, ['form'], ''),
      form: node('Form', { formName: 'Ticket', entryType: 'ticket' }, ['title', 'message', 'send']),
      title: node('FormText', { name: 'title', label: 'Title' }, [], 'form'),
      message: node('FormTextarea', { name: 'message', label: 'Message' }, [], 'form'),
      send: node('FormSubmit', {}, [], 'form'),
    };
    const id = await publishPage('new-ticket', form);
    const key = `p.${id}.form`;
    expect((await get('/new-ticket', bob)).body).toContain(`name="_csrf" value="${bob.csrf}"`);
    const body = new FormData();
    for (const [name, value] of Object.entries({
      pp_token: formToken(key, Date.now() - 10_000), _csrf: bob.csrf, title: 'From form', message: 'typed', status: 'done', memberId: alice.id,
    })) body.set(name, value);
    const sent = await app.inject({
      method: 'POST', url: `/pp-forms/${key}`, payload: body, cookies: bob.cookies, headers: { origin: ORIGIN, accept: 'application/json' },
    });
    expect(sent.statusCode, sent.body).toBe(200);
    const [row] = await db.select().from(entries).where(eq(entries.title, 'From form'));
    expect(row).toMatchObject({ memberId: bob.id, data: { message: 'typed', status: 'open' } });
  });

  it('limits how many entries a member makes in an hour, also after deleting them', async () => {
    const frank = await registerMember('frank');
    for (let i = 0; i < 5; i++) await ticket(frank, `t${i}`, 'm');
    const [one] = await db.select().from(entries).where(eq(entries.memberId, frank.id));
    expect((await post(`/pp-account/entries/ticket/${one!.id}/delete`, {}, frank)).statusCode).toBe(200);
    expect((await post('/pp-account/entries/ticket', { title: 'six', message: 'm' }, frank)).statusCode).toBe(429);
  });

  it('exports and deletes everything of a person', async () => {
    const data = await adminRequest('GET', `/members/${bob.id}/export`);
    expect(data.entries.map((entry: { title: string }) => entry.title)).toContain('Bob screen');
    expect(JSON.stringify(data)).not.toContain('passwordHash');
    await adminRequest('DELETE', `/members/${bob.id}?everything=true`);
    expect((await get('/pp-account/api/entries/ticket', bob)).statusCode).toBe(401);
    const [row] = await db.select().from(entries).where(eq(entries.title, 'Bob screen'));
    expect(row!.deletedAt).not.toBeNull();
    expect(row!.memberId).toBeNull();
  });
});

describe('who can see this', () => {
  let groups: Member;

  beforeAll(async () => {
    groups = await registerMember('grace');
  });

  it('protects a page, and leads to the login and back', async () => {
    const id = await publishPage('portal', tree([['text', 'Text', { text: 'portalsecret' }]]));
    await adminRequest('PUT', `/pages/${id}/access`, { access: { who: 'groups', groups: [staffGroup] } });
    expect((await get('/portal')).headers.location).toBe('/pp-account/login?next=%2Fportal');
    expect((await get('/portal', alice)).statusCode).toBe(404);
    expect((await get('/search?q=portalsecret', alice)).body).not.toContain('href="/portal"');
    expect((await get('/sitemap.xml')).body).not.toContain('/portal');
    await adminRequest('PATCH', `/members/${groups.id}`, { groups: [staffGroup] });
    const allowed = await get('/portal', groups);
    expect(allowed.body).toContain('portalsecret');
    expect(allowed.headers['cache-control']).toBe('private, no-store');

    const back = await app.inject({
      method: 'POST', url: '/pp-account/login', headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ email: groups.email, password: PASSWORD, next: '/portal' }).toString(),
    });
    expect(back.headers.location).toBe('/portal');
    const away = await app.inject({
      method: 'POST', url: '/pp-account/login', headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ email: groups.email, password: PASSWORD, next: '//evil.example' }).toString(),
    });
    expect(away.headers.location).toBe('/');
  });

  it('shows elements by member conditions', async () => {
    const rules = (subject: string, value = '') => ({
      enabled: true, groupLogic: 'and', groups: [{ id: 'g', logic: 'and', conditions: [{ id: 'c', subject, operator: 'equals', value }] }],
    });
    await publishPage('conditions', tree([
      ['a', 'Text', { text: 'for-members', visibilityRules: rules('member.logged_in') }],
      ['b', 'Text', { text: 'for-staff', visibilityRules: rules('member.group', 'staff') }],
    ]));
    expect((await get('/conditions')).body).not.toMatch(/for-members|for-staff/);
    expect((await get('/conditions', alice)).body).toContain('for-members');
    expect((await get('/conditions', alice)).body).not.toContain('for-staff');
    expect((await get('/conditions', groups)).body).toContain('for-staff');
  });

  it('delivers protected files only through the check', async () => {
    const form = new FormData();
    form.set('file', new Blob(['%PDF-1.4\n%secret\n'], { type: 'application/pdf' }), 'secret.pdf');
    const upload = await app.inject({ method: 'POST', url: `${API}/media`, cookies: admin.cookies, payload: form });
    const file = upload.json().data.media;
    const changed = (await adminRequest('PUT', `/media/${file.id}`, { access: { who: 'members' } })).media;
    expect(changed.url).toBe(`/pp-files/${file.filename}`);
    expect((await get(file.url)).statusCode).toBe(404);
    expect((await get(changed.url)).statusCode).toBe(404);
    expect((await get(`/uploads/..%2Fprivate-uploads%2F${file.filename}`, alice)).statusCode).not.toBe(200);
    const served = await get(changed.url, alice);
    expect(served.statusCode).toBe(200);
    expect(served.headers['cache-control']).toBe('private, no-store');

    const open = (await adminRequest('PUT', `/media/${file.id}`, { access: null })).media;
    expect((await get(open.url)).statusCode).toBe(200);
  });
});
