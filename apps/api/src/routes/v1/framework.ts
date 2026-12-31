// The parts of the public API: how a route is declared, cursors, field selection and errors.
// Every route is declared with its schemas, and the OpenAPI file is made from the same declaration

import type { FastifyInstance, FastifyReply, FastifyRequest, HTTPMethods } from 'fastify';
import { z } from 'zod';
import { and, asc, desc, eq, gt, lt, or, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Permission } from '@pagepress/types';
import { assertPermissions } from '../../lib/permissions.js';
import { badRequest } from '../../lib/errors.js';

export interface ApiRoute<Q extends z.ZodType = z.ZodType, B extends z.ZodType = z.ZodType> {
  method: Extract<HTTPMethods, 'GET' | 'POST' | 'PUT' | 'DELETE'>;
  /** Fastify notation, such as `/entries/:type/:id` */
  url: string;
  summary: string;
  /** `{type}` stands for the slug of the content type in the address */
  permission: string | null;
  query?: Q;
  body?: B;
  /** The body is a file, sent as multipart/form-data */
  upload?: boolean;
  bodyLimit?: number;
  status?: number;
  handler: (context: {
    request: FastifyRequest;
    reply: FastifyReply;
    params: Record<string, string>;
    query: z.output<Q>;
    body: z.output<B>;
  }) => Promise<unknown>;
}

/** An answer with a list: `data` and `nextCursor` */
export class ListAnswer {
  constructor(readonly data: unknown[], readonly nextCursor: string | null) {}
}

export const defineRoute = <Q extends z.ZodType, B extends z.ZodType>(route: ApiRoute<Q, B>) => route as unknown as ApiRoute;

export function register(fastify: FastifyInstance, routes: ApiRoute[]): void {
  for (const route of routes) {
    fastify.route({
      method: route.method,
      url: route.url,
      ...(route.bodyLimit && { bodyLimit: route.bodyLimit }),
      handler: async (request, reply) => {
        const params = request.params as Record<string, string>;
        if (route.permission) {
          if (params.type && !/^[a-z][a-z0-9-]{0,39}$/.test(params.type)) throw badRequest('Unknown content type');
          assertPermissions(request.user!, route.permission.replace('{type}', params.type ?? '') as Permission);
        }
        const query = route.query ? route.query.parse(request.query) : undefined;
        const body = route.body ? route.body.parse(request.body) : undefined;
        const result = await route.handler({ request, reply, params, query, body });
        reply.status(route.status ?? 200);
        return reply.send(result instanceof ListAnswer ? { data: result.data, nextCursor: result.nextCursor } : { data: result });
      },
    });
  }
}

// ─── Lists ─────────────────────────────────────────────────────────────

/** The query every list takes, besides its own filters. `sorts` are the columns it can be sorted by */
export const listQuery = <const S extends readonly [string, ...string[]]>(sorts: S) => ({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(1000).optional(),
  sort: z.enum(sorts).default(sorts[0] as S[number] as never),
  order: z.enum(['asc', 'desc']).default('desc'),
  /** Comma separated, such as `id,title,data.price` */
  fields: z.string().max(1000).optional(),
});

interface ListParts {
  limit: number;
  cursor?: string;
  sort: string;
  order: 'asc' | 'desc';
  fields?: string;
}

const cursorSchema = z.tuple([z.string(), z.union([z.string(), z.number()]), z.string()]);

/**
 * Keyset paging: the cursor holds the sort value and ID of the last row, so that rows added in between
 * are neither shown twice nor left out
 */
export function paging(query: ListParts, columns: Record<string, AnyColumn>, id: AnyColumn) {
  const column = columns[query.sort]!;
  const dir = query.order === 'asc' ? asc : desc;
  const further = query.order === 'asc' ? gt : lt;
  let after: SQL | undefined;
  if (query.cursor) {
    let parsed: z.output<typeof cursorSchema>;
    try {
      parsed = cursorSchema.parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')));
    } catch {
      throw badRequest('This cursor is not valid');
    }
    const [sort, value, lastId] = parsed;
    if (sort !== query.sort) throw badRequest('This cursor belongs to another sort order');
    const at = column.dataType === 'date' ? new Date(value) : value;
    after = or(further(column, at), and(eq(column, at), further(id, lastId)));
  }
  return {
    after,
    orderBy: [dir(column), dir(id)],
    /** One row more than asked for says whether there is a next page */
    limit: query.limit + 1,
    answer<R extends { id: string }>(rows: R[], shape: (row: R) => object | Promise<object>): Promise<ListAnswer> {
      const shown = rows.slice(0, query.limit);
      const last = shown.at(-1) as Record<string, unknown> | undefined;
      let next: string | null = null;
      if (rows.length > query.limit && last) {
        const value = last[query.sort];
        next = Buffer.from(JSON.stringify([query.sort, value instanceof Date ? value.getTime() : value, last.id])).toString('base64url');
      }
      return Promise.all(shown.map(shape)).then((data) => new ListAnswer(data.map((item) => select(item, query.fields)), next));
    },
  };
}

/** Only the named fields. `data.price` picks one value of `data`. `id` always comes along */
export function select(item: object, fields: string | undefined): object {
  if (!fields) return item;
  const source = item as Record<string, unknown>;
  const result: Record<string, unknown> = Object.hasOwn(source, 'id') ? { id: source.id } : {};
  for (const path of fields.split(',').map((part) => part.trim()).filter(Boolean)) {
    const [first = '', second] = path.split('.');
    if (!Object.hasOwn(source, first)) continue;
    const value = source[first];
    if (second === undefined) result[first] = value;
    else if (value && typeof value === 'object' && Object.hasOwn(value, second)) {
      result[first] = { ...(result[first] as object | undefined), [second]: (value as Record<string, unknown>)[second] };
    }
  }
  return result;
}
