// Forms: what is sent is checked against the published page, spam is kept apart, and a message is
// saved before anything else happens. No email leaves the machine: it is captured

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import * as fsp from 'fs/promises';
import type { FastifyInstance } from 'fastify';
import { csvCell } from '@pagepress/types';
import { db } from '../lib/db.js';
import { emailLog, formSubmissions, jobs } from '../lib/schema.js';
import { env } from '../lib/env.js';
import { hooks } from '../lib/hooks.js';
import { runDueJobs } from '../lib/jobs.js';
import { formToken } from '../lib/form-token.js';
import { isPrivateAddress, postJson, webhooks } from '../lib/webhook.js';
import { formUploadsDir, pruneSubmissions } from '../lib/submissions.js';
import { buildApp } from '../app.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

let app: FastifyInstance;
let owner: TestSession;
let pageId: string;
let key: string;

const node = (type: string, props: object, parent: string, nodes: string[] = []) => ({
  type: { resolvedName: type }, props, parent, nodes, linkedNodes: {}, isCanvas: nodes.length > 0, displayName: type, custom: {}, hidden: false,
});

const fields = {
  name: node('FormText', { name: 'name', label: 'Name', required: true, errorText: 'Tell us your name' }, 'step'),
  email: node('FormEmail', { name: 'email', label: 'Email', required: true }, 'step'),
  topic: node('FormSelect', { name: 'topic', label: 'Topic', options: ['Sales', 'Other'] }, 'form'),
  other: node('FormText', { name: 'other', label: 'Which', required: true, showField: 'topic', showOperator: 'equals', showValue: 'Other' }, 'form'),
  source: node('FormHidden', { name: 'source', value: 'contact-page' }, 'form'),
  file: node('FormFile', { name: 'file', label: 'Attachment' }, 'form'),
  consent: node('FormConsent', { name: 'consent', label: 'I agree', required: true }, 'form'),
  send: node('FormSubmit', { buttonLabel: 'Send it' }, 'form'),
};

const formProps = {
  formName: 'Contact', notifyTo: 'owner@example.test', notifySubject: 'From {{name}}', notifyText: '{{all}}',
  confirmation: true, confirmSubject: 'Hello {{name}}', confirmText: 'You wrote as {{name}}',
};

const content = (props: object = formProps) => ({
  ROOT: node('Container', {}, '', ['form']),
  form: node('Form', props, 'ROOT', ['step', 'topic', 'other', 'source', 'file', 'consent', 'send']),
  step: node('FormStep', { title: 'You' }, 'form', ['name', 'email']),
  ...fields,
});

const admin = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, session = owner) =>
  app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, ...(payload ? { payload } : {}) });

async function createPage(slug: string, tree: object) {
  const response = await admin('POST', '/pages', { title: slug, slug, published: true, contentJson: tree });
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json().data.page.id as string;
}

interface Send {
  values?: Record<string, string>;
  token?: string;
  json?: boolean;
  origin?: string | null;
  file?: { name: string; data: string | Buffer };
  form?: string;
  server?: FastifyInstance;
}

const valid = { name: 'Ada', email: 'ada@example.test', consent: 'yes' };

function send({ values = valid, token, json = true, origin = 'http://localhost:80', file, form = key, server = app }: Send = {}) {
  const body = new FormData();
  body.set('pp_token', token ?? formToken(form, Date.now() - 10_000));
  for (const [name, value] of Object.entries(values)) body.set(name, value);
  if (file) body.set('file', new Blob([file.data]), file.name);
  return server.inject({
    method: 'POST', url: `/pp-forms/${form}`, payload: body,
    headers: { ...(origin && { origin, referer: `${origin}/contact` }), ...(json && { accept: 'application/json' }) },
  });
}

const stored = () => db.select().from(formSubmissions);
const answers = async () => Object.fromEntries((await stored()).at(-1)!.data.map((item) => [item.name, item.value]));

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
  pageId = await createPage('contact', content());
  key = `p.${pageId}.form`;
});

afterAll(async () => { await app.close(); });

afterEach(async () => {
  env.EMAIL_DELIVERY = 'capture';
  hooks.removeOwner('forms-test');
  vi.restoreAllMocks();
  await db.delete(formSubmissions);
  await db.delete(jobs);
  await db.delete(emailLog);
});

describe('the page', () => {
  it('writes a normal form with labels, a trap field and no settings of the form', async () => {
    const html = (await app.inject('/contact')).body;
    expect(html).toContain(`action="/pp-forms/${key}"`);
    expect(html).toMatch(/enctype="multipart\/form-data"/i);
    expect(html).toContain('name="pp_website"');
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="pp_token"/);
    expect(html).toContain('for="pp-');
    expect(html).not.toContain('owner@example.test');
    // With `no-referrer` a browser would send `Origin: null`
    expect((await app.inject('/contact')).headers['referrer-policy']).toBe('same-origin');
    // A field that depends on another one is not required by the browser
    expect(/<input[^>]*name="other"[^>]*>/.exec(html)![0]).not.toContain('required');
  });
});

describe('sending', () => {
  it('saves a valid message with the sender, the page and a hash of the address', async () => {
    const response = await send();
    expect(response.json()).toEqual({ success: true, data: { message: 'Thank you, your message has been sent.' } });
    const [row] = await stored();
    expect(row).toMatchObject({ status: 'new', formId: key, formName: 'Contact', page: '/contact' });
    expect(row!.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await answers()).toMatchObject({ name: 'Ada', email: 'ada@example.test', consent: 'yes', source: 'contact-page' });
  });

  it('answers without JavaScript with a page, and shows errors at the fields', async () => {
    const bad = await send({ json: false, values: { name: '', email: 'nope', consent: '' } });
    expect(bad.statusCode).toBe(422);
    expect(bad.headers['content-type']).toContain('text/html');
    expect(bad.body).toContain('Tell us your name');
    expect(bad.body).toContain('Enter a valid email address');
    expect(bad.body).toContain('value="nope"');
    const input = /<input[^>]*name="name"[^>]*>/.exec(bad.body)![0];
    expect(input).toContain('aria-invalid="true"');
    expect(input).toContain('autofocus');
    const describedBy = /aria-describedby="([^"]+)"/.exec(input)![1]!;
    expect(bad.body).toContain(`id="${describedBy}"`);
    expect(await stored()).toHaveLength(0);

    const good = await send({ json: false });
    expect(good.statusCode).toBe(200);
    expect(good.body).toContain('your message has been sent');
    expect(await stored()).toHaveLength(1);
  });

  it('returns the errors as data to the script', async () => {
    const response = await send({ values: { name: 'A', email: 'x', consent: 'yes', topic: 'Invented' } });
    expect(response.statusCode).toBe(422);
    expect(Object.keys(response.json().errors).sort()).toEqual(['email', 'topic']);
  });

  it('takes the fields and their rules from the published page only', async () => {
    const response = await send({ values: { ...valid, source: 'forged', admin: 'true', 'required_name': 'false' } });
    expect(response.statusCode).toBe(200);
    expect(await answers()).toMatchObject({ source: 'contact-page' });
    expect(Object.keys(await answers())).not.toContain('admin');
    // Leaving out a required field is refused, whatever the browser claims
    expect((await send({ values: { email: valid.email, consent: 'yes' } })).json().errors).toHaveProperty('name');
  });

  it('asks a dependent field only when it shows, and drops it when it does not', async () => {
    expect((await send({ values: { ...valid, topic: 'Other' } })).json().errors).toHaveProperty('other');
    expect((await send({ values: { ...valid, topic: 'Sales', other: 'ignored' } })).statusCode).toBe(200);
    expect(await answers()).not.toHaveProperty('other');
  });

  it('refuses forms that are not published or do not exist', async () => {
    const draft = (await admin('POST', '/pages', { title: 'Draft', slug: 'draft', contentJson: content() })).json().data.page.id;
    expect((await send({ form: `p.${draft}.form` })).statusCode).toBe(404);
    expect((await send({ form: `p.${pageId}.name` })).statusCode).toBe(404);
    expect((await send({ form: 'nonsense' })).statusCode).toBe(404);
  });

  it('only reads multipart form data', async () => {
    const response = await app.inject({ method: 'POST', url: `/pp-forms/${key}`, payload: valid });
    expect(response.statusCode).toBe(415);
  });
});

describe('spam', () => {
  const statusOf = async (options: Send) => {
    const response = await send(options);
    expect(response.json()).toMatchObject({ success: true });
    return (await stored()).at(-1)!.status;
  };

  it('keeps suspicious messages in the spam folder and sends nothing for them', async () => {
    expect(await statusOf({ values: { ...valid, pp_website: 'http://spam.example' } })).toBe('spam');
    expect(await statusOf({ token: formToken(key) })).toBe('spam');
    expect(await statusOf({ token: 'forged' })).toBe('spam');
    expect(await statusOf({ token: formToken('p.other.form', Date.now() - 10_000) })).toBe('spam');
    expect(await statusOf({ origin: 'https://evil.example' })).toBe('spam');
    expect(await statusOf({ origin: null })).toBe('spam');
    expect(await db.select().from(jobs)).toHaveLength(0);
  });

  it('checks Turnstile when the form and the settings ask for it', async () => {
    const id = await createPage('guarded', content({ ...formProps, turnstile: true }));
    expect((await admin('PUT', '/forms/settings', { turnstileSiteKey: 'site-key', turnstileSecret: 'secret', retentionDays: 0, spamDays: 30 })).statusCode).toBe(200);
    expect((await admin('GET', '/forms/settings')).body).not.toContain('"secret"');
    expect((await app.inject('/guarded')).body).toContain('data-sitekey="site-key"');

    const check = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
      new Response(JSON.stringify({ success: (init!.body as URLSearchParams).get('response') === 'good' })));
    const form = `p.${id}.form`;
    expect(await statusOf({ form, values: { ...valid, 'cf-turnstile-response': 'good' } })).toBe('new');
    expect(await statusOf({ form })).toBe('spam');
    check.mockRejectedValue(new Error('offline'));
    expect(await statusOf({ form, values: { ...valid, 'cf-turnstile-response': 'good' } })).toBe('spam');
    await admin('PUT', '/forms/settings', { turnstileSiteKey: '', turnstileSecret: '', retentionDays: 0, spamDays: 30 });
  });

  it('limits how much one address can send', async () => {
    const limited = await buildApp({ rateLimit: true });
    await limited.ready();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await send({ server: limited })).statusCode);
    expect(codes.filter((code) => code === 429)).toHaveLength(2);
    await limited.close();
    // And per hour, from what is stored
    for (let i = 0; i < 20; i++) await send();
    expect((await send()).statusCode).toBe(429);
  });
});

describe('actions', () => {
  const mails = () => db.select().from(emailLog);

  it('keeps the message when SMTP is down and sends the email later', async () => {
    env.EMAIL_DELIVERY = 'smtp';
    await admin('PUT', '/email/settings', { host: '127.0.0.1', port: 1, secure: false, user: '', from: 'site@example.test', fromName: 'Site' });
    expect((await send()).statusCode).toBe(200);
    await runDueJobs();
    expect(await stored()).toHaveLength(1);
    expect((await mails()).map((mail) => mail.status)).toEqual(['queued', 'queued']);
    expect((await mails())[0]!.error).toBeTruthy();

    env.EMAIL_DELIVERY = 'capture';
    await runDueJobs(new Date(Date.now() + 2 * 60_000));
    expect((await mails()).map((mail) => mail.status)).toEqual(['captured', 'captured']);
  });

  it('creates no second recipient from a line break, and escapes values', async () => {
    const sent: Array<{ to: string; subject: string; replyTo?: string }> = [];
    hooks.filters.on('email.send', (value) => { sent.push(value); return value; }, { owner: 'forms-test' });
    await send({ values: { ...valid, name: 'x\r\nBcc: a@b.c <b>' } });
    await runDueJobs();
    expect(sent.map((mail) => mail.to).sort()).toEqual(['ada@example.test', 'owner@example.test']);
    for (const mail of sent) expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(sent.find((mail) => mail.to === 'owner@example.test')!.replyTo).toBe('ada@example.test');
    const html = (await mails()).map((mail) => mail.html).join('');
    expect(html).toContain('&#60;b&#62;');
    expect(html).not.toContain('<b>');
    expect((await send({ values: { ...valid, email: 'a@b.test\nBcc: a@b.c' } })).statusCode).toBe(422);
  });

  it('confirms to one address only a few times a day', async () => {
    for (let i = 0; i < 5; i++) await send({ values: { ...valid, email: 'a_b@example.test' } });
    await runDueJobs();
    expect((await mails()).filter((mail) => mail.recipient === 'a_b@example.test')).toHaveLength(3);
  });

  it('calls the webhook and the hook, in order', async () => {
    const id = await createPage('hooked', content({ formName: 'Hooked', webhookUrl: 'https://93.184.216.34/in', redirectUrl: '/thanks' }));
    const calls: unknown[] = [];
    vi.spyOn(webhooks, 'post').mockImplementation(async (url, body) => { calls.push([url, body]); });
    hooks.actions.on('form.submitted', (event) => { calls.push(event.formName); }, { owner: 'forms-test' });
    expect((await send({ form: `p.${id}.form` })).json().data).toEqual({ redirect: '/thanks' });
    const plain = await send({ form: `p.${id}.form`, json: false });
    expect([plain.statusCode, plain.headers.location]).toEqual([303, '/thanks']);
    await runDueJobs();
    expect(calls).toHaveLength(4);
    expect(calls[0]).toEqual(['https://93.184.216.34/in', expect.objectContaining({ data: expect.objectContaining({ name: 'Ada' }) })]);
    expect(calls.at(-1)).toBe('Hooked');
  });

  it('makes a draft entry', async () => {
    const id = await createPage('entries', content({ entryType: 'post' }));
    await send({ form: `p.${id}.form` });
    await runDueJobs();
    const found = (await admin('GET', '/entries?type=post')).body;
    expect(found).toContain('Ada');
  });

  it('never calls an address inside the own network', async () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fd00::1']) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
    for (const url of ['http://127.0.0.1:1/', 'http://localhost:1/', 'http://[::1]/', 'http://2130706433/']) {
      await expect(postJson(url, {}), url).rejects.toThrow('private network');
    }
    await expect(postJson('file:///etc/passwd', {})).rejects.toThrow('http');
  });
});

describe('files', () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

  it('stores a file privately and gives it only to someone with permission', async () => {
    expect((await send({ file: { name: 'photo.png', data: png } })).statusCode).toBe(200);
    const [row] = await stored();
    const value = row!.data.find((item) => item.name === 'file')!.value as { file: string };
    expect(await fsp.readdir(formUploadsDir())).toContain(value.file);
    expect((await app.inject(`/uploads/${value.file}`)).statusCode).toBe(404);

    const url = `/forms/submissions/${row!.id}/files/file`;
    expect((await app.inject(`/pp-admin/api${url}`)).statusCode).toBe(401);
    expect((await admin('GET', url, undefined, await loginAs(app, 'viewer'))).statusCode).toBe(403);
    const download = await admin('GET', url);
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(download.rawPayload).toEqual(png);

    await admin('POST', '/forms/submissions/delete', { ids: [row!.id] });
    expect(await fsp.readdir(formUploadsDir())).not.toContain(value.file);
  });

  it('refuses other kinds and content that does not fit the name', async () => {
    for (const file of [{ name: 'run.html', data: '<script></script>' }, { name: 'fake.png', data: 'not an image' }, { name: 'x.svg', data: '<svg></svg>' }]) {
      expect((await send({ file })).json().errors, file.name).toHaveProperty('file');
    }
    expect((await send({ file: { name: 'big.txt', data: 'a'.repeat(6 * 1024 * 1024) } })).json().errors.file).toContain('5 MB');
  });
});

describe('inbox', () => {
  const inbox = (query = '') => `/forms/${encodeURIComponent(key)}/submissions${query}`;

  it('lists, searches, marks, exports and deletes', async () => {
    await send({ values: { ...valid, name: '=HYPERLINK("x")' } });
    await send({ values: { ...valid, name: 'Grace', email: 'grace@example.test' } });
    await send({ values: { ...valid, pp_website: 'x' } });

    expect((await admin('GET', '/forms')).json().data.forms[0]).toMatchObject({ formId: key, formName: 'Contact', total: 2, unread: 2, spam: 1 });
    expect((await admin('GET', inbox())).json().data.total).toBe(2);
    expect((await admin('GET', inbox('?status=spam'))).json().data.total).toBe(1);
    const [found] = (await admin('GET', inbox('?search=grace'))).json().data.submissions;
    expect(found.ipHash).toBeUndefined();
    await admin('PUT', '/forms/submissions/status', { ids: [found.id], status: 'read' });
    expect((await admin('GET', inbox('?status=read'))).json().data.total).toBe(1);

    const csv = (await admin('GET', `/forms/${encodeURIComponent(key)}/export.csv`)).body;
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('@x')).toBe(`"'@x"`);
    expect(csvCell('-1')).toBe(`"'-1"`);
    expect(csvCell('+1')).toBe(`"'+1"`);

    const privacy = await admin('POST', '/forms/privacy/search', { email: 'GRACE@example.test' });
    expect(privacy.json().data.submissions).toHaveLength(1);
    expect((await admin('POST', '/forms/privacy/delete', { email: 'grace@example.test' })).json().data.deleted).toBe(1);
    expect(await stored()).toHaveLength(2);
  });

  it('needs its permissions', async () => {
    const viewer = await loginAs(app, 'viewer');
    const editor = await loginAs(app, 'editor');
    expect((await app.inject('/pp-admin/api/forms')).statusCode).toBe(401);
    expect((await admin('GET', '/forms', undefined, viewer)).statusCode).toBe(403);
    expect((await admin('GET', '/forms', undefined, editor)).statusCode).toBe(200);
    expect((await admin('POST', '/forms/submissions/delete', { ids: ['x'] }, editor)).statusCode).toBe(403);
    expect((await admin('POST', '/forms/privacy/delete', { email: 'a@b.test' }, editor)).statusCode).toBe(403);
    expect((await admin('PUT', '/forms/settings', { turnstileSiteKey: '', retentionDays: 1, spamDays: 1 }, editor)).statusCode).toBe(403);
    expect((await admin('PUT', '/forms/submissions/status', { ids: ['x'], status: 'read', extra: 1 })).statusCode).toBe(400);
  });

  it('deletes old messages after the set time', async () => {
    await send();
    await send({ values: { ...valid, pp_website: 'x' } });
    await pruneSubmissions(new Date(Date.now() + 40 * 86_400_000));
    // Spam goes after 30 days, the rest stays until a time is set
    expect((await stored()).map((row) => row.status)).toEqual(['new']);
    await admin('PUT', '/forms/settings', { turnstileSiteKey: '', retentionDays: 10, spamDays: 30 });
    await pruneSubmissions(new Date(Date.now() + 11 * 86_400_000));
    expect(await stored()).toHaveLength(0);
  });
});
