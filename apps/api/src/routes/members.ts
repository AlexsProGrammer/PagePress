// The members in the admin: list, invite, approve, block, groups, export, delete and the settings

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MEMBER_STATUSES, memberSettingsSchema } from '@pagepress/types';
import * as accounts from '../lib/members.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { audit } from '../lib/activity-log.js';

const id = z.strictObject({ id: z.string().max(100) });
const groups = z.array(z.string().max(100)).max(50);

export async function membersRoutes(fastify: FastifyInstance): Promise<void> {
  const read = { preHandler: [requireAuth, requirePermission('members.read')] };
  const manage = { preHandler: [requireAuth, requirePermission('members.manage')] };
  const origin = (request: { protocol: string; headers: { host?: string } }) => `${request.protocol}://${request.headers.host ?? 'localhost'}`;

  fastify.get('/', read, async (request, reply) => {
    const query = z.strictObject({
      search: z.string().max(200).optional(), status: z.enum(MEMBER_STATUSES).optional(),
      page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25),
    }).parse(request.query);
    return reply.send({ success: true, data: await accounts.listMembers(query) });
  });

  fastify.get('/settings', read, async (_request, reply) => reply.send({ success: true, data: await accounts.getMemberSettings() }));

  fastify.put('/settings', manage, async (request, reply) => {
    const settings = await accounts.saveMemberSettings(memberSettingsSchema.parse(request.body));
    await audit(request, 'members.settings', { type: 'settings', name: 'members' }, { registration: settings.registration });
    return reply.send({ success: true, data: settings });
  });

  fastify.get('/groups', read, async (_request, reply) => reply.send({ success: true, data: { groups: await accounts.listGroups() } }));

  fastify.post('/groups', manage, async (request, reply) => {
    const { name } = z.strictObject({ name: z.string().trim().min(1).max(60) }).parse(request.body);
    const group = await accounts.createGroup(name);
    await audit(request, 'members.group.create', { type: 'member_group', id: group.id, name });
    return reply.status(201).send({ success: true, data: { group } });
  });

  fastify.delete('/groups/:id', manage, async (request, reply) => {
    const params = id.parse(request.params);
    await accounts.deleteGroup(params.id);
    await audit(request, 'members.group.delete', { type: 'member_group', id: params.id });
    return reply.send({ success: true, data: null });
  });

  fastify.post('/invite', manage, async (request, reply) => {
    const body = z.strictObject({ email: z.email().max(254), groups: groups.default([]) }).parse(request.body);
    await accounts.inviteMember(body.email, body.groups, origin(request));
    await audit(request, 'members.invite', { type: 'member', name: body.email });
    return reply.status(201).send({ success: true, data: null });
  });

  fastify.patch('/:id', manage, async (request, reply) => {
    const params = id.parse(request.params);
    const body = z.strictObject({ status: z.enum(['active', 'blocked']).optional(), groups: groups.optional() }).parse(request.body);
    const member = await accounts.changeMember(params.id, body, origin(request));
    await audit(request, 'members.update', { type: 'member', id: params.id, name: member.email }, body);
    return reply.send({ success: true, data: { member } });
  });

  // Everything stored about a person leaves the server here, so it needs the right to manage
  fastify.get('/:id/export', manage, async (request, reply) => {
    const params = id.parse(request.params);
    const data = await accounts.exportMember(params.id);
    await audit(request, 'members.export', { type: 'member', id: params.id });
    return reply.header('Content-Disposition', 'attachment; filename="member.json"').header('Cache-Control', 'private, no-store')
      .send({ success: true, data });
  });

  fastify.delete('/:id', manage, async (request, reply) => {
    const params = id.parse(request.params);
    const { everything } = z.strictObject({ everything: z.enum(['true', 'false']).default('false') }).parse(request.query);
    await accounts.deleteMember(params.id, everything === 'true', request.ip);
    await audit(request, 'members.delete', { type: 'member', id: params.id }, { everything });
    return reply.send({ success: true, data: null });
  });
}
