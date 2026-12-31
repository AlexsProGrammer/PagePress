// The OpenAPI file, made from the declarations of the routes, and a page that shows it without scripts

import { z } from 'zod';
import { escapeHtml } from '@pagepress/blocks';
import { APP_VERSION } from '../../lib/version.js';
import type { ApiRoute } from './framework.js';

type Json = Record<string, unknown>;

const schemaOf = (schema: z.ZodType) => z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Json;

const errorBody = {
  type: 'object', required: ['error'],
  properties: { error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } } },
};

export function openapi(routes: ApiRoute[]): Json {
  const paths: Record<string, Json> = {};
  for (const route of routes) {
    const path = route.url.replace(/:(\w+)/g, '{$1}');
    const parameters: Json[] = [...route.url.matchAll(/:(\w+)/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));
    if (route.query) {
      const { properties = {}, required = [] } = schemaOf(route.query) as { properties?: Record<string, Json>; required?: string[] };
      parameters.push(...Object.entries(properties).map(([name, schema]) => ({ name, in: 'query', required: required.includes(name), schema })));
    }
    const content = route.upload
      ? { 'multipart/form-data': { schema: { type: 'object', properties: { title: { type: 'string' }, altText: { type: 'string' }, file: { type: 'string', format: 'binary' } }, required: ['file'] } } }
      : route.body && { 'application/json': { schema: schemaOf(route.body) } };
    (paths[path] ??= {})[route.method.toLowerCase()] = {
      summary: route.summary,
      description: route.permission ? `Needs the permission ${route.permission}` : 'Needs any API key',
      ...(parameters.length > 0 && { parameters }),
      ...(content && { requestBody: { required: true, content } }),
      responses: {
        [route.status ?? 200]: { description: 'Success: `data`, and `nextCursor` for lists' },
        default: { description: 'Error', content: { 'application/json': { schema: errorBody } } },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'PagePress API', version: APP_VERSION,
      description: 'Send the key as `Authorization: Bearer pp_...`. Lists are paged with `cursor`. Each key has a limit per minute.',
    },
    servers: [{ url: '/api/v1' }],
    security: [{ apiKey: [] }],
    components: { securitySchemes: { apiKey: { type: 'http', scheme: 'bearer' } } },
    paths,
  };
}

export function docsPage(routes: ApiRoute[]): string {
  const document = openapi(routes) as { info: { description: string }; paths: Record<string, Record<string, Json>> };
  const sections = Object.entries(document.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => `
<section><h2><code>${method.toUpperCase()} /api/v1${escapeHtml(path)}</code></h2>
<p>${escapeHtml(String(operation.summary))}. ${escapeHtml(String(operation.description))}.</p>
<details><summary>Parameters and body</summary><pre>${escapeHtml(JSON.stringify({ parameters: operation.parameters, requestBody: operation.requestBody }, null, 2))}</pre></details></section>`));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>PagePress API</title></head>
<body><main><h1>PagePress API</h1><p>${escapeHtml(document.info.description)}</p>
<p><a href="/api/v1/openapi.json">OpenAPI file</a></p>${sections.join('')}</main></body></html>`;
}
