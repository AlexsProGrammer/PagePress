// plugin.json: what a plugin says about itself. It is read without running any of its code

import * as fs from 'fs';
import * as path from 'path';
import semver from 'semver';
import { z } from 'zod';
import { PLUGIN_ID, RESERVED_IDS } from './paths.js';

const id = z.string().regex(PLUGIN_ID, 'Use 2 to 40 lower case letters, digits and hyphens')
  .refine((value) => !RESERVED_IDS.has(value), 'This ID is reserved');
const range = z.string().refine((value) => semver.validRange(value) !== null, 'Not a version range');

export const manifestSchema = z.strictObject({
  id,
  name: z.string().min(1).max(80),
  version: z.string().refine((value) => semver.valid(value) !== null, 'Not a version like 1.2.0'),
  description: z.string().max(300).optional(),
  /** A Lucide icon name for the card of the plugin */
  icon: z.string().regex(/^[a-z0-9-]{1,40}$/, 'Use the name of a Lucide icon').optional(),
  /** What the plugin says it brings. Shown before it is activated, when none of its code has run */
  provides: z.strictObject({
    blocks: z.array(z.string().max(80)).max(100).default([]),
    adminPages: z.array(z.string().max(80)).max(50).default([]),
    hooks: z.array(z.string().max(80)).max(100).default([]),
  }).optional(),
  requires: z.strictObject({
    pagepress: range.optional(),
    plugins: z.record(id, range).optional(),
  }).default({}),
  /** Information for the person installing. It restricts nothing */
  permissions: z.array(z.string().max(60)).max(50).default([]),
});

export type Manifest = z.infer<typeof manifestSchema>;

export class ManifestError extends Error {}

export function readManifest(folder: string): Manifest {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(folder, 'plugin.json'), 'utf8'));
  } catch {
    throw new ManifestError('plugin.json is missing or is not valid JSON');
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ManifestError(`plugin.json is not valid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  if (!fs.existsSync(path.join(folder, 'dist', 'server.js'))) throw new ManifestError('dist/server.js is missing');
  return parsed.data;
}
