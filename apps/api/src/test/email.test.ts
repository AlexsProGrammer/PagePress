// Email and account emails. Nothing leaves this machine: emails are captured, or sent to a server
// that runs inside the test

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { SMTPServer } from 'smtp-server';
import type { AddressInfo } from 'net';
import { eq } from 'drizzle-orm';
import { createTestApp, createUser, loginAs, logIn, TEST_PASSWORD, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { accountTokens, emailLog, jobs, siteSettings, users } from '../lib/schema.js';
import { env } from '../lib/env.js';
import { runDueJobs, RETRY_DELAYS_MS } from '../lib/jobs.js';
import { resetPassword } from '../lib/account.js';
import { hooks } from '../lib/hooks.js';
import { hashToken } from '../lib/tokens.js';

const API = '/pp-admin/api';
const NEW_PASSWORD = 'Another-Password-2';

describe('email', () => {
  let app: FastifyInstance;
  let owner: TestSession;
  let admin: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
    owner = await loginAs(app, 'super_admin');
    admin = await loginAs(app, 'admin');
  });
  afterAll(async () => { await app.close(); });
  afterEach(async () => {
    env.EMAIL_DELIVERY = 'capture';
    hooks.removeOwner('test');
    await db.delete(jobs);
    await db.delete(emailLog);
  });

  const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, session?: TestSession) =>
    app.inject({ method, url: `${API}${url}`, ...(session ? { cookies: session.cookies } : {}), ...(payload ? { payload } : {}) });

  const sent = async () => db.select().from(emailLog);
  const tokenIn = (text: string | null) => /token=([0-9a-f]+)|invite=([0-9a-f]+)/.exec(text ?? '')!.slice(1).find(Boolean)!;

  async function resetLink(email: string): Promise<string> {
    await db.delete(accountTokens);
    await call('POST', '/auth/forgot-password', { email });
    await runDueJobs();
    const mail = (await sent()).find((entry) => entry.recipient === email)!;
    return tokenIn(mail.text);
  }

  it('answers the same for an unknown address, and sends nothing', async () => {
    const user = await createUser();
    const known = await call('POST', '/auth/forgot-password', { email: user.email });
    const unknown = await call('POST', '/auth/forgot-password', { email: 'nobody@example.test' });
    expect(unknown.statusCode).toBe(known.statusCode);
    expect(unknown.body).toBe(known.body);
    await runDueJobs();
    expect((await sent()).map((entry) => entry.recipient)).toEqual([user.email]);
  });

  it('lets a reset link work once, stores only a hash, and ends all sessions', async () => {
    const session = await loginAs(app, 'editor');
    const token = await resetLink(session.user.email);
    const [stored] = await db.select().from(accountTokens);
    expect(stored!.id).toBe(hashToken(token));
    // No readable token anywhere in the queue
    expect(JSON.stringify(await db.select().from(jobs))).not.toContain(token);

    expect((await call('POST', '/auth/reset-password', { token, password: 'short' })).statusCode).toBe(400);
    expect((await call('POST', '/auth/reset-password', { token, password: NEW_PASSWORD })).statusCode).toBe(200);
    expect((await call('GET', '/auth/me', undefined, session)).statusCode).toBe(401);
    expect((await call('POST', '/auth/login', { identifier: session.user.email, password: NEW_PASSWORD })).statusCode).toBe(200);
    expect((await call('POST', '/auth/reset-password', { token, password: NEW_PASSWORD })).statusCode).toBe(400);
  });

  it('does not accept a reset link after 61 minutes', async () => {
    const user = await createUser();
    const token = await resetLink(user.email);
    await expect(resetPassword(token, NEW_PASSWORD, new Date(Date.now() + 61 * 60_000))).rejects.toThrow(/not valid/);
    await expect(resetPassword(token, NEW_PASSWORD, new Date(Date.now() + 59 * 60_000))).resolves.toBe(user.id);
  });

  it('retries when the SMTP server cannot be reached, then reports it on the dashboard', async () => {
    env.EMAIL_DELIVERY = 'smtp';
    const smtp = { host: '127.0.0.1', port: 1, secure: false, user: '', from: 'site@example.test', fromName: 'Site' };
    expect((await call('PUT', '/email/settings', smtp, owner)).statusCode).toBe(200);
    const invite = await call('POST', '/invites', { email: 'new@example.test', send: true }, owner);
    expect(invite.statusCode).toBe(400);

    await db.insert(siteSettings).values({ key: 'siteUrl', value: 'https://example.test' }).onConflictDoNothing();
    const { clearSettingsCache } = await import('../lib/settings-service.js');
    clearSettingsCache();
    expect((await call('POST', '/invites', { email: 'new@example.test', send: true }, owner)).statusCode).toBe(201);

    let now = new Date();
    for (const delay of [0, ...RETRY_DELAYS_MS]) {
      now = new Date(now.getTime() + delay);
      await runDueJobs(now);
    }
    const [entry] = await sent();
    expect(entry).toMatchObject({ status: 'failed', html: null, text: null });
    expect(entry!.error).toBeTruthy();
    const attention = (await call('GET', '/dashboard/attention', undefined, owner)).json().data.items;
    expect(attention).toContainEqual(expect.objectContaining({ kind: 'failedJobs', count: 1 }));
    expect((await call('GET', '/dashboard/attention', undefined, admin)).json().data.items).not.toContainEqual(expect.objectContaining({ kind: 'failedJobs' }));
    await db.delete(siteSettings).where(eq(siteSettings.key, 'siteUrl'));
    clearSettingsCache();
  });

  it('sends through SMTP with the stored password, which the browser never gets', async () => {
    const mails: string[] = [];
    let login = '';
    const server = new SMTPServer({
      authOptional: false,
      allowInsecureAuth: true,
      disabledCommands: ['STARTTLS'],
      onAuth: (auth, _session, done) => { login = `${auth.username}:${auth.password}`; done(null, { user: auth.username }); },
      onData: (stream, _session, done) => {
        let data = '';
        stream.on('data', (chunk) => { data += String(chunk); });
        stream.on('end', () => { mails.push(data); done(); });
      },
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      env.EMAIL_DELIVERY = 'smtp';
      const smtp = {
        host: '127.0.0.1', port: (server.server.address() as AddressInfo).port, secure: false,
        user: 'mailer', from: 'site@example.test', fromName: 'Site',
      };
      const saved = await call('PUT', '/email/settings', { ...smtp, password: 'smtp-secret-123' }, owner);
      expect(saved.body).not.toContain('smtp-secret-123');
      expect(saved.json().data.smtp.hasPassword).toBe(true);
      expect((await call('GET', '/email/settings', undefined, owner)).body).not.toContain('enc:');
      const [stored] = await db.select().from(siteSettings).where(eq(siteSettings.key, 'emailSmtp'));
      expect(JSON.stringify(stored)).not.toContain('smtp-secret-123');
      // Another server does not get the stored password
      expect((await call('PUT', '/email/settings', { ...smtp, host: 'localhost' }, owner)).statusCode).toBe(400);

      const test = await call('POST', '/email/test', { to: 'someone@example.test' }, owner);
      expect(test.statusCode).toBe(200);
      expect(login).toBe('mailer:smtp-secret-123');
      expect(mails).toHaveLength(1);
      expect(mails[0]).toContain('someone@example.test');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('is for super admins only', async () => {
    for (const url of ['/email/settings', '/email/log', '/email/templates', '/email/jobs']) {
      expect((await call('GET', url, undefined, admin)).statusCode).toBe(403);
      expect((await call('GET', url)).statusCode).toBe(401);
    }
  });

  it('uses the edited text, escapes it, and lets a plugin change or take over the email', async () => {
    const text = { subject: 'Hi {{siteName}}', body: 'Hello <b>you</b>\n\n{{link}}' };
    const preview = await call('POST', '/email/templates/passwordReset/preview', text, owner);
    expect(preview.json().data.html).toContain('&#60;b&#62;');
    expect(preview.json().data.html).not.toContain('<b>you');
    expect((await call('PUT', '/email/templates/test', { subject: 'Changed\r\nBcc: x@example.test', body: 'b' }, owner)).statusCode).toBe(200);

    let handled = false;
    hooks.filters.on('email.send', (value) => ({ ...value, subject: `[x] ${value.subject}` }), { owner: 'test' });
    await call('POST', '/email/test', { to: 'a@example.test' }, owner);
    expect((await sent())[0]).toMatchObject({ status: 'captured', subject: '[x] Changed Bcc: x@example.test' });

    env.EMAIL_DELIVERY = 'smtp';
    await db.delete(emailLog);
    hooks.filters.on('email.send', (value) => { handled = true; return { ...value, handled: true }; }, { owner: 'test' });
    expect((await call('POST', '/email/test', { to: 'a@example.test' }, owner)).statusCode).toBe(200);
    expect(handled).toBe(true);
    expect((await sent())[0]).toMatchObject({ status: 'sent', html: null });
  });

  it('emails an invite, and the link works', async () => {
    const response = await call('POST', '/invites', { email: 'invited@example.test', send: true }, owner);
    expect(response.statusCode).toBe(201);
    await runDueJobs();
    const [mail] = await sent();
    expect(mail!.recipient).toBe('invited@example.test');
    expect((await call('GET', `/invites/validate/${tokenIn(mail!.text)}`)).statusCode).toBe(200);
    expect((await call('POST', '/invites', { send: true }, owner)).statusCode).toBe(400);
  });

  it('changes an email address only after it is confirmed, and tells the old one', async () => {
    const user = await createUser();
    const session = await logIn(app, user);
    const response = await call('PUT', '/auth/profile', { email: 'moved@example.test', currentPassword: TEST_PASSWORD }, session);
    expect(response.json().data).toMatchObject({ pendingEmail: 'moved@example.test', user: { email: user.email } });
    await runDueJobs();
    const mails = await sent();
    expect(mails.map((mail) => mail.recipient).sort()).toEqual(['moved@example.test', user.email].sort());
    const token = tokenIn(mails.find((mail) => mail.recipient === 'moved@example.test')!.text);

    expect((await call('POST', '/auth/confirm-email', { token })).statusCode).toBe(200);
    expect((await db.select().from(users).where(eq(users.id, user.id)))[0]!.email).toBe('moved@example.test');
    expect((await call('POST', '/auth/confirm-email', { token })).statusCode).toBe(400);
  });
});
