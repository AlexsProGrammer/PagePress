// /pp-account — what visitors do with their own account and entries. Every change checks that it comes
// from this site, and that of a member also the CSRF token of the session. Nothing here touches the admin

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { z } from 'zod';
import { loopQuerySchema } from '@pagepress/types';
import type { MemberInfo } from '@pagepress/plugin-sdk';
import * as accounts from '../lib/members.js';
import { memberCreate, memberDelete, memberUpdate, ownVisible, type MemberValues } from '../lib/member-entries.js';
import { localPath } from '../lib/member-data.js';
import { newQueryCache, runQuery } from '../lib/query-entries.js';
import { getType } from '../lib/content-types.js';
import { typeReadable } from '../lib/access.js';
import { renderPage } from '../lib/page-renderer.js';
import { getSettings } from '../lib/settings-service.js';
import { viewerOf } from '../lib/viewer.js';
import { logActivity } from '../lib/activity-log.js';
import { fromThisSite } from './form-submit.js';
import { AppError, badRequest, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { buildFullPage } from '../lib/renderer.js';
import { getTheme } from '../lib/theme-service.js';

const PAGES: Record<string, { block: string; title: string }> = {
  login: { block: 'LoginForm', title: 'Log in' },
  register: { block: 'RegisterForm', title: 'Create an account' },
  forgot: { block: 'ForgotPasswordForm', title: 'Forgot password' },
  reset: { block: 'ForgotPasswordForm', title: 'New password' },
  profile: { block: 'ProfileForm', title: 'Your account' },
};
const CONFIRM: Record<string, string> = { confirm: 'Confirm your email address', 'confirm-email': 'Confirm your new email address' };

const short = z.string().max(300);
const password = z.string().min(1).max(200);
const email = z.string().trim().max(254).pipe(z.email());
const name = z.string().trim().min(1).max(100).transform((value) => value.replace(/[\r\n]+/g, ' '));

type Body = Record<string, unknown>;

/** `field_*` of the profile */
const profileFields = (body: Body): Body => Object.fromEntries(Object.entries(body).filter(([key]) => key.startsWith('field_')));

const wantsJson = (request: FastifyRequest) => (request.headers.accept ?? '').includes('application/json')
  || (request.headers['content-type'] ?? '').startsWith('application/json');

/** The fields that belong to the request itself, not to what is changed */
const OWN_FIELDS = new Set(['_csrf', '_back', 'next']);
const valuesOf = (body: Body): MemberValues => z.record(z.string().max(40), z.union([z.string().max(100_000), z.number(), z.boolean()]))
  .parse(Object.fromEntries(Object.entries(body).filter(([key]) => !OWN_FIELDS.has(key))));

function withQuery(path: string, key: 'pp' | 'pp_error', code: string): string {
  const url = new URL(path, 'http://local');
  url.searchParams.delete('pp');
  url.searchParams.delete('pp_error');
  url.searchParams.set(key, code);
  return `${url.pathname}${url.search}`;
}

function errorCode(action: string, error: AppError | z.ZodError): string {
  if (error instanceof z.ZodError) return 'input';
  if (error.statusCode === 429) return 'too-many';
  if (action === 'login') return 'login';
  if (error.statusCode === 403) return error.message === 'csrf' ? 'csrf' : 'refused';
  if (error.statusCode === 401) return 'csrf';
  if (/link/i.test(error.message)) return 'link';
  if (/password/i.test(error.message)) return 'password';
  if (/closed|invitation/i.test(error.message)) return 'closed';
  if (/already an account/i.test(error.message)) return 'exists';
  return 'input';
}

/** Answer with JSON, or send the browser back to where the form was with a message */
async function answer(
  request: FastifyRequest, reply: FastifyReply, action: string, run: () => Promise<{ notice?: string; go?: string; data?: unknown }>,
) {
  reply.header('Cache-Control', 'no-store');
  const body = (request.body ?? {}) as Body;
  try {
    if (!await fromThisSite(request)) throw new AppError(403, 'FORBIDDEN', 'csrf');
    const result = await run();
    if (wantsJson(request)) return reply.send({ success: true, data: result.data ?? { notice: result.notice ?? null } });
    const to = result.go ?? withQuery(localPath(body._back, `/pp-account/${PAGES[action] ? action : 'profile'}`), 'pp', result.notice ?? 'saved');
    return reply.status(303).header('Location', to).send();
  } catch (error) {
    if (!(error instanceof AppError || error instanceof z.ZodError) || wantsJson(request)) throw error;
    const back = localPath(body._back, `/pp-account/${PAGES[action] ? action : 'profile'}`);
    return reply.status(303).header('Location', withQuery(back, 'pp_error', errorCode(action, error))).send();
  }
}

/** The member of a change, with a valid CSRF token */
async function member(request: FastifyRequest): Promise<MemberInfo> {
  const found = await accounts.memberOf(request);
  if (!found) throw unauthorized('Log in first');
  if (!accounts.csrfValid(request, found, (request.body as Body | undefined)?._csrf)) throw forbidden('csrf');
  return found;
}

const log = (request: FastifyRequest, action: string, entityType: string, entityId?: string, entityName?: string) =>
  logActivity({ userId: null, username: 'visitor', action: `member.${action}`, entityType, entityId, entityName, ipAddress: request.ip });

const origin = (request: FastifyRequest) => `${request.protocol}://${request.headers.host ?? 'localhost'}`;

export async function accountRoutes(fastify: FastifyInstance, options: { limitRequests: boolean }): Promise<void> {
  if (options.limitRequests) {
    await fastify.register(rateLimit, {
      global: true, max: 30, timeWindow: '1 minute', allowList: (request) => request.method === 'GET',
    });
  }
  fastify.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 512 * 1024 }, (_request, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  // ─── Built-in pages ──────────────────────────────────────────────────

  fastify.get('/:page', async (request, reply) => {
    const { page } = z.strictObject({ page: z.string().max(40) }).parse(request.params);
    const query = z.record(z.string(), z.string().max(500)).catch({}).parse(request.query);
    const settings = await getSettings();
    reply.header('Cache-Control', 'private, no-store').header('Referrer-Policy', 'same-origin');

    // A click confirms: programs that open links of emails must not use them up
    if (Object.hasOwn(CONFIRM, page)) {
      const token = /^[0-9a-f]{64}$/.test(query.token ?? '') ? query.token! : '';
      const html = buildFullPage({
        theme: await getTheme(), title: CONFIRM[page]!, language: settings.language, noIndex: true, noFollow: true, css: '',
        bodyHtml: `<main style="max-width:420px;margin:48px auto;padding:0 16px"><h1>${CONFIRM[page]}</h1>`
          + `<form method="post" action="/pp-account/${page}"><input type="hidden" name="token" value="${token}">`
          + '<button type="submit">Confirm</button></form></main>',
      });
      return reply.type('text/html').send(html);
    }
    const known = Object.hasOwn(PAGES, page) ? PAGES[page]! : null;
    if (!known) throw notFound('Page not found');

    const node = (type: string, props: object, nodes: string[] = []) => ({ type: { resolvedName: type }, props, nodes, custom: {}, linkedNodes: {} });
    const rendered = await renderPage({
      id: '', title: known.title, slug: page, path: `/pp-account/${page}`, settings: {},
      contentJson: { ROOT: node('Container', { padding: '48px 16px' }, ['block']), block: { ...node(known.block, {}), parent: 'ROOT' } },
    }, settings, {
      preview: true, query, viewer: await viewerOf(request), member: await accounts.memberOf(request),
    });
    return reply.type('text/html').send(rendered.html);
  });

  // ─── Accounts ────────────────────────────────────────────────────────

  fastify.post('/register', (request, reply) => answer(request, reply, 'register', async () => {
    const body = request.body as Body;
    const input = z.object({
      name, password, email: email.optional(), invite: short.optional(),
    }).parse(body);
    if (!input.email && !input.invite) throw badRequest('An email address is required');
    const result = await accounts.register({ ...input, email: input.email ?? '', fields: profileFields(body) }, origin(request));
    await log(request, 'register', 'member');
    return result === 'registered' ? { go: `${(await accounts.getMemberSettings()).loginPath}?pp=registered` } : { notice: result };
  }));

  fastify.post('/confirm', (request, reply) => answer(request, reply, 'login', async () => {
    const status = await accounts.confirmRegistration(z.object({ token: short }).parse(request.body).token);
    await log(request, 'confirm', 'member');
    return { go: `${(await accounts.getMemberSettings()).loginPath}?pp=${status === 'active' ? 'confirmed' : 'approval'}` };
  }));

  fastify.post('/login', (request, reply) => answer(request, reply, 'login', async () => {
    const body = z.object({ email, password, next: z.string().max(500).optional() }).parse(request.body);
    await accounts.login(request, reply, body.email, body.password);
    await log(request, 'login', 'member');
    const settings = await accounts.getMemberSettings();
    return { go: localPath(body.next, settings.afterLoginPath) };
  }));

  fastify.post('/logout', (request, reply) => answer(request, reply, 'login', async () => {
    const current = await member(request);
    await accounts.logout(request, reply);
    await log(request, 'logout', 'member', current.id);
    return { go: (await accounts.getMemberSettings()).loginPath };
  }));

  fastify.post('/forgot', (request, reply) => answer(request, reply, 'forgot', async () => {
    await accounts.requestReset(z.object({ email }).parse(request.body).email, origin(request));
    await log(request, 'forgot', 'member');
    return { notice: 'reset-sent' };
  }));

  fastify.post('/reset', (request, reply) => answer(request, reply, 'reset', async () => {
    const body = z.object({ token: short, password }).parse(request.body);
    await accounts.resetPassword(body.token, body.password);
    await log(request, 'reset', 'member');
    return { go: `${(await accounts.getMemberSettings()).loginPath}?pp=reset` };
  }));

  fastify.post('/profile', (request, reply) => answer(request, reply, 'profile', async () => {
    const current = await member(request);
    const body = request.body as Body;
    await accounts.updateProfile(current, z.object({ name }).parse(body).name, profileFields(body));
    await log(request, 'profile', 'member', current.id);
    return { notice: 'saved' };
  }));

  fastify.post('/password', (request, reply) => answer(request, reply, 'profile', async () => {
    const current = await member(request);
    const body = z.object({ current: password, password }).parse(request.body);
    await accounts.changePassword(current, body.current, body.password, request, reply);
    await log(request, 'password', 'member', current.id);
    return { notice: 'saved' };
  }));

  fastify.post('/email', (request, reply) => answer(request, reply, 'profile', async () => {
    const current = await member(request);
    const body = z.object({ email, password }).parse(request.body);
    await accounts.requestEmailChange(current, body.email, body.password, request.ip, origin(request));
    await log(request, 'email', 'member', current.id);
    return { notice: 'email-sent' };
  }));

  fastify.post('/confirm-email', (request, reply) => answer(request, reply, 'login', async () => {
    await accounts.confirmEmailChange(z.object({ token: short }).parse(request.body).token);
    await log(request, 'confirm-email', 'member');
    return { go: '/pp-account/profile?pp=email-changed' };
  }));

  fastify.post('/delete', (request, reply) => answer(request, reply, 'profile', async () => {
    const current = await member(request);
    await accounts.deleteOwnAccount(current, z.object({ password }).parse(request.body).password, request, reply);
    await log(request, 'delete', 'member', current.id);
    return { go: `${(await accounts.getMemberSettings()).loginPath}?pp=deleted` };
  }));

  // ─── Entries ─────────────────────────────────────────────────────────

  const params = z.object({ type: z.string().max(40), id: z.string().max(100) });
  const item = (entry: { id: string; title: string; data: Record<string, unknown> }) => ({ id: entry.id, title: entry.title, data: entry.data });

  fastify.get('/api/entries/:type', async (request, reply) => {
    const type = await getType(params.pick({ type: true }).parse(request.params).type);
    const current = await accounts.memberOf(request);
    const audience = { member: current };
    if (!typeReadable(type, audience)) throw current ? forbidden('You may not read this') : unauthorized('Log in first');
    const { page } = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) }).parse(request.query);
    const found = await runQuery(type, { query: loopQuerySchema.parse({ type: type.slug, limit: 50, pagination: 'numbers' }), page }, newQueryCache(audience));
    reply.header('Cache-Control', 'private, no-store');
    return reply.send({
      success: true,
      data: { entries: found.items.map((one) => ({ id: one.id, title: one.title, fields: one.fields })), totalPages: found.totalPages },
    });
  });

  fastify.get('/api/entries/:type/:id', async (request, reply) => {
    const { type, id } = params.parse(request.params);
    const current = await accounts.memberOf(request);
    if (!current) throw unauthorized('Log in first');
    const found = await ownVisible(current, type, id);
    if (!found.entry.published && found.entry.memberId !== current.id) throw notFound('Entry not found');
    reply.header('Cache-Control', 'private, no-store');
    return reply.send({ success: true, data: { entry: item(found.entry) } });
  });

  fastify.post('/entries/:type', (request, reply) => answer(request, reply, 'profile', async () => {
    const current = await member(request);
    const { type } = params.pick({ type: true }).parse(request.params);
    const entry = await memberCreate(current, type, valuesOf(request.body as Body));
    await log(request, 'entry.create', type, entry.id, entry.title);
    return { notice: 'created', data: { entry: item(entry) } };
  }));

  fastify.post('/entries/:type/:id', (request, reply) => answer(request, reply, 'profile', async () => {
    const current = await member(request);
    const { type, id } = params.parse(request.params);
    const entry = await memberUpdate(current, type, id, valuesOf(request.body as Body));
    await log(request, 'entry.update', type, id, entry.title);
    return { notice: 'saved', data: { entry: item(entry) } };
  }));

  fastify.post('/entries/:type/:id/delete', (request, reply) => answer(request, reply, 'profile', async () => {
    const current = await member(request);
    const { type, id } = params.parse(request.params);
    await memberDelete(current, type, id, request.ip);
    await log(request, 'entry.delete', type, id);
    return { notice: 'saved' };
  }));
}
