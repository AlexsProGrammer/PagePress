// Login and sessions: how long they last, what ends them, and how guessing is slowed down

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { createTestApp, createUser, loginAs, TEST_PASSWORD, type TestSession, type TestUser } from './helpers.js';
import { buildApp } from '../app.js';
import { db } from '../lib/db.js';
import { invites, sessions, users } from '../lib/schema.js';
import { getSetupToken } from '../lib/setup-token.js';
import { normalizeStoredData } from '../lib/normalize-data.js';
import { hashToken } from '../lib/tokens.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';

const API = '/pp-admin/api';
const HOUR = 60 * 60 * 1000;

describe('login and sessions', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const login = (identifier: string, password = TEST_PASSWORD, ip = '10.0.0.1') =>
    app.inject({ method: 'POST', url: `${API}/auth/login`, remoteAddress: ip, payload: { identifier, password } });

  const me = (session: Pick<TestSession, 'cookies'>) =>
    app.inject({ url: `${API}/auth/me`, cookies: session.cookies });

  /** Another login of the same user */
  async function loginAgain(user: TestUser): Promise<Record<string, string>> {
    const response = await login(user.username);
    return { [SESSION_COOKIE_NAME]: response.cookies[0]!.value };
  }

  it('needs the setup token for the first account', async () => {
    const register = (setupToken?: string) =>
      app.inject({
        method: 'POST',
        url: `${API}/auth/register`,
        payload: { username: 'owner', email: 'Owner@Example.Test', password: TEST_PASSWORD, setupToken },
      });

    expect((await register()).statusCode).toBe(403);
    expect((await register('wrong-token')).statusCode).toBe(403);
    expect((await app.inject(`${API}/auth/setup-status`)).json().data).toEqual({ setupComplete: false });

    const created = await register(getSetupToken());
    expect(created.statusCode).toBe(201);
    expect(created.json().data.user.email).toBe('owner@example.test');
    expect((await login('OWNER@example.TEST')).statusCode).toBe(200);
  });

  it('stores only the hash of the session ID', async () => {
    const session = await loginAs(app);
    const [stored] = await db.select().from(sessions).where(eq(sessions.userId, session.user.id));

    expect(stored!.id).toBe(hashToken(session.cookies[SESSION_COOKIE_NAME]!));
    expect((await me({ cookies: { [SESSION_COOKIE_NAME]: stored!.id } })).statusCode).toBe(401);
  });

  it('keeps an active user logged in for 30 hours, writing and sending the cookie only sometimes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const session = await loginAs(app);
    let renewals = 0;

    for (let hour = 1; hour <= 30; hour++) {
      vi.setSystemTime(Date.now() + HOUR);
      const response = await me(session);
      expect(response.statusCode, `after ${hour} hours`).toBe(200);
      const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
      if (cookie) {
        renewals += 1;
        expect(cookie.value).toBe(session.cookies[SESSION_COOKIE_NAME]);
        expect(cookie.expires!.getTime()).toBeGreaterThan(Date.now() + 23 * HOUR);
      }
    }

    expect(renewals).toBe(2);
  });

  it('ends a session 30 days after the login, however active the user is', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const session = await loginAs(app);
    const start = Date.now();

    while (Date.now() < start + 29 * 24 * HOUR) {
      vi.setSystemTime(Date.now() + 10 * HOUR);
      expect((await me(session)).statusCode).toBe(200);
    }
    vi.setSystemTime(start + 30 * 24 * HOUR + 1000);
    expect((await me(session)).statusCode).toBe(401);
  });

  it('removes the cookie with the options it was set with', async () => {
    const session = await loginAs(app);
    const set = (await login(session.user.username)).cookies[0]!;
    const cleared = (await app.inject({ method: 'POST', url: `${API}/auth/logout`, cookies: session.cookies })).cookies;

    expect(cleared).toHaveLength(1);
    expect(cleared[0]).toMatchObject({ value: '', path: set.path, sameSite: set.sameSite, httpOnly: true });
    expect((await me(session)).statusCode).toBe(401);
  });

  it('ends the other sessions when the password is changed', async () => {
    const session = await loginAs(app);
    const other = { cookies: await loginAgain(session.user) };

    const response = await app.inject({
      method: 'PUT', url: `${API}/auth/profile`, cookies: session.cookies,
      payload: { currentPassword: TEST_PASSWORD, newPassword: 'Another-Password-2' },
    });

    expect(response.statusCode).toBe(200);
    expect((await me(other)).statusCode).toBe(401);
    expect((await me(session)).statusCode).toBe(200);
  });

  it('does not treat a wrong current password as the end of the session', async () => {
    const session = await loginAs(app);
    const response = await app.inject({
      method: 'PUT', url: `${API}/auth/profile`, cookies: session.cookies,
      payload: { currentPassword: 'Wrong-Password-1', newPassword: 'Another-Password-2' },
    });
    expect(response.statusCode).toBe(400);
  });

  it.each([
    ['resets the password', { password: 'Another-Password-2' }],
    ['changes the role', { role: 'viewer' }],
  ])('ends all sessions when an admin %s', async (_name, change) => {
    const admin = await loginAs(app, 'admin');
    const target = await loginAs(app, 'editor');

    const rename = await app.inject({
      method: 'PUT', url: `${API}/users/${target.user.id}`, cookies: admin.cookies,
      payload: { username: `renamed-${target.user.id.slice(0, 8)}` },
    });
    expect(rename.statusCode).toBe(200);
    expect((await me(target)).statusCode).toBe(200);

    const response = await app.inject({
      method: 'PUT', url: `${API}/users/${target.user.id}`, cookies: admin.cookies, payload: change,
    });
    expect(response.statusCode).toBe(200);
    expect((await me(target)).statusCode).toBe(401);
    expect((await me(admin)).statusCode).toBe(200);
  });

  it('lists the own sessions and ends them', async () => {
    const session = await loginAs(app);
    const second = { cookies: await loginAgain(session.user) };
    const third = { cookies: await loginAgain(session.user) };
    const stranger = await loginAs(app);
    const call = (method: 'GET' | 'DELETE', url = '', cookies = session.cookies) =>
      app.inject({ method, url: `${API}/auth/sessions${url}`, cookies });

    const list = (await call('GET')).json().data.sessions;
    expect(list).toHaveLength(3);
    expect(list.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    const secondId = hashToken(second.cookies[SESSION_COOKIE_NAME]!);
    expect((await call('DELETE', `/${secondId}`, stranger.cookies)).statusCode).toBe(404);
    expect((await call('DELETE', `/${secondId}`)).statusCode).toBe(200);
    expect((await me(second)).statusCode).toBe(401);

    expect((await call('DELETE')).json().data.ended).toBe(1);
    expect((await me(third)).statusCode).toBe(401);
    expect((await me(session)).statusCode).toBe(200);
    expect((await me(stranger)).statusCode).toBe(200);
  });

  it('slows down one address without locking out the account', async () => {
    const user = await createUser();
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      statuses.push((await login(user.username, 'Wrong-Password-1', '192.0.2.1')).statusCode);
    }

    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429, 429]);
    expect((await login(user.username, TEST_PASSWORD, '192.0.2.1')).statusCode).toBe(429);
    expect((await login(user.username, TEST_PASSWORD, '192.0.2.2')).statusCode).toBe(200);
  });

  it('lets an address try again after the delay, and after an admin unlocks the account', async () => {
    const admin = await loginAs(app, 'admin');
    const user = await createUser();
    const fail = (ip: string) => login(user.username, 'Wrong-Password-1', ip);
    for (let i = 0; i < 5; i++) await fail('192.0.2.3');

    const [locked] = await db.select().from(users).where(eq(users.id, user.id));
    expect(locked!.failedLoginAttempts).toBe(5);
    expect(locked!.lockedAt).not.toBeNull();

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 3000);
    expect((await fail('192.0.2.3')).statusCode).toBe(401);
    expect((await fail('192.0.2.3')).statusCode).toBe(429);

    await app.inject({ method: 'POST', url: `${API}/users/${user.id}/unlock`, cookies: admin.cookies });
    expect((await login(user.username, TEST_PASSWORD, '192.0.2.3')).statusCode).toBe(200);
  });

  it('takes as long and says the same for unknown and known users', async () => {
    const user = await createUser();
    const tries = 20;
    const total = { known: 0, unknown: 0 };
    const answers = new Set<string>();

    for (let i = 0; i < tries; i++) {
      for (const kind of ['known', 'unknown'] as const) {
        const identifier = kind === 'known' ? user.username : `nobody-${i}`;
        const start = performance.now();
        // A new address each time, so that no delay applies
        const response = await login(identifier, 'Wrong-Password-1', `198.51.100.${i}`);
        total[kind] += performance.now() - start;
        answers.add(response.body);
      }
    }

    expect(answers.size).toBe(1);
    const difference = Math.abs(total.known - total.unknown) / Math.max(total.known, total.unknown);
    expect(difference).toBeLessThan(0.2);
  }, 60_000);

  it('limits login, register and invite check to 10 requests a minute', async () => {
    const limited = await buildApp({ rateLimit: true });
    await limited.ready();
    const requests = [
      { method: 'POST', url: `${API}/auth/login`, payload: {} },
      { method: 'POST', url: `${API}/auth/register`, payload: {} },
      { method: 'GET', url: `${API}/invites/validate/nothing` },
    ] as const;

    for (const request of requests) {
      for (let i = 0; i < 10; i++) expect((await limited.inject(request)).statusCode).not.toBe(429);
      expect((await limited.inject(request)).statusCode, request.url).toBe(429);
    }
    await limited.close();
  });

  it('converts stored emails and invite tokens, and stops at duplicates', async () => {
    const user = await createUser();
    const other = await createUser();
    await db.update(users).set({ email: 'Mixed@Example.Test' }).where(eq(users.id, user.id));
    await db.insert(invites).values({
      id: 'old', token: 'plain-token', email: 'New@Example.Test',
      createdBy: user.id, expiresAt: new Date(Date.now() + HOUR),
    });

    await normalizeStoredData(db);
    await normalizeStoredData(db);

    const email = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0]!.email;
    expect(await email(user.id)).toBe('mixed@example.test');
    // The link that was already sent keeps working
    expect((await app.inject(`${API}/invites/validate/plain-token`)).json().data.invite.email).toBe('new@example.test');

    await db.update(users).set({ email: 'MIXED@example.test' }).where(eq(users.id, other.id));
    await expect(normalizeStoredData(db)).rejects.toThrow(/mixed@example\.test.*Nothing was changed/);
    expect(await email(other.id)).toBe('MIXED@example.test');
  });
});
