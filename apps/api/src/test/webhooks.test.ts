import { createHmac } from 'crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

// A name that points at the server itself, as an attacker would set one up
vi.mock('dns', async (original) => {
  const dns = await original<typeof import('dns')>();
  return {
    ...dns,
    lookup: (hostname: string, options: unknown, callback: (error: null, addresses: unknown) => void) => {
      if (hostname === 'internal.example.test') return callback(null, [{ address: '127.0.0.1', family: 4 }]);
      if (hostname === 'public.example.test') return callback(null, [{ address: '93.184.216.34', family: 4 }]);
      return (dns.lookup as (...args: unknown[]) => void)(hostname, options, callback);
    },
  };
});

import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { assertPublicAddress, download, send, webhooks } from '../lib/webhook.js';
import { runDueJobs } from '../lib/jobs.js';

let app: FastifyInstance;
let admin: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  admin = await loginAs(app, 'super_admin');
});
afterEach(() => vi.restoreAllMocks());

const api = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, session = admin) =>
  app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, ...(payload && { payload }) });

describe('webhook addresses', () => {
  it.each(['http://169.254.169.254/latest/meta-data', 'http://internal.example.test/hook', 'http://localhost/x', 'http://[::1]/x', 'http://2130706433/x'])(
    'refuses %s when saved and when sent', async (url) => {
      const response = await api('POST', '/webhooks', { name: 'bad', url, events: ['page.published'] });
      expect(response.statusCode, response.body).toBe(400);
      await expect(send(url, '{}', {})).rejects.toThrow(/private network/);
      await expect(download(url, 100)).rejects.toThrow(/private network/);
    });

  it('accepts a public name', async () => {
    await expect(assertPublicAddress('https://public.example.test/x')).resolves.toBeUndefined();
  });
});

describe('deliveries', () => {
  it('signs, records, retries and sends again', async () => {
    const created = (await api('POST', '/webhooks', { name: 'site', url: 'https://public.example.test/hook', events: ['page.published'] })).json().data;
    const sent: Array<{ body: string; headers: Record<string, string> }> = [];
    const spy = vi.spyOn(webhooks, 'send').mockImplementation(async (_url, body, headers) => { sent.push({ body, headers }); return 500; });

    await api('POST', '/pages', { title: 'Hello', slug: 'hello', published: true });
    await runDueJobs();
    expect(sent).toHaveLength(1);
    const { body, headers } = sent[0]!;
    const [, time, mac] = /^t=(\d+),v1=([0-9a-f]+)$/.exec(headers['X-PagePress-Signature']!)!;
    expect(mac).toBe(createHmac('sha256', created.secret).update(`${time}.${body}`).digest('hex'));
    expect(JSON.parse(body)).toMatchObject({ event: 'page.published', data: { title: 'Hello' } });

    const deliveries = async () => (await api('GET', `/webhooks/${created.id}/deliveries`)).json().data.deliveries;
    expect(await deliveries()).toMatchObject([{ status: 'failed', responseStatus: 500, attempts: 1 }]);
    // Tried again after a pause
    spy.mockResolvedValue(204);
    await runDueJobs(new Date(Date.now() + 2 * 60_000));
    expect(await deliveries()).toMatchObject([{ status: 'ok', attempts: 2 }]);

    const [delivery] = await deliveries();
    expect((await api('POST', `/webhooks/${created.id}/deliveries/${delivery.id}/resend`)).statusCode).toBe(200);
    await runDueJobs();
    expect(await deliveries()).toMatchObject([{ status: 'ok', attempts: 3 }]);
    expect((await api('GET', '/webhooks')).body).not.toContain('whsec_');
  });

  it('needs api.manage', async () => {
    expect((await api('GET', '/webhooks', undefined, await loginAs(app, 'editor'))).statusCode).toBe(403);
  });
});
