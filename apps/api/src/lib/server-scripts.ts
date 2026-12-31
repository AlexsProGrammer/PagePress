// Scripts of the type `server`: each one is a small plugin of its own, with the same `pp` object.
// The code is the body of `setup(pp)`, in TypeScript. They only run with ALLOW_SERVER_SCRIPTS=true,
// are loaded when the server starts, and one that crashes it is switched off at the next start

import * as fs from 'fs';
import * as path from 'path';
import { stripTypeScriptTypes } from 'module';
import { pathToFileURL } from 'url';
import { and, asc, eq } from 'drizzle-orm';
import type { Plugin } from '@pagepress/plugin-sdk';
import { db } from './db.js';
import { env } from './env.js';
import { scripts } from './schema.js';
import { logActivity } from './activity-log.js';
import { badRequest } from './errors.js';
import { recordScriptError } from './script-errors.js';
import { pluginLogger, safeMode, startPlugin, unload, watchErrors } from './plugins/runtime.js';

export function serverScriptsDir(): string {
  return path.join(path.dirname(path.resolve(env.DATABASE_URL.replace('file:', ''))), 'server-scripts');
}

/** Written before a script starts, deleted afterwards. Still there at the next start: it crashed the server */
const markerFile = () => path.join(serverScriptsDir(), '.starting');

/** The ID the script has as a plugin: the owner of its hooks, and the part of its API address */
export const ownerOf = (scriptId: string) => `script-${scriptId.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 24)}`;

/** The JavaScript of a script. Refuses code with a syntax error, or TypeScript that cannot be just removed */
export function compileScript(code: string): string {
  try {
    return stripTypeScriptTypes(`export default async function setup(pp) {\n${code}\n}\n`);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n').find((line) => line.trim()) ?? error.message : String(error);
    throw badRequest(`The code has a syntax error: ${reason}`, { code: [reason] });
  }
}

async function disable(scriptId: string, reason: string): Promise<void> {
  pluginLogger().error(`Server script ${scriptId} was switched off: ${reason}`);
  await db.update(scripts).set({ enabled: false }).where(eq(scripts.id, scriptId));
  await recordScriptError(scriptId, { message: reason });
  await logActivity({ userId: null, username: 'system', action: 'script.failed', entityType: 'script', entityId: scriptId, details: { error: reason } });
}

async function start(row: { id: string; name: string; code: string }): Promise<void> {
  const id = ownerOf(row.id);
  const file = path.join(serverScriptsDir(), `${id}.mjs`);
  fs.writeFileSync(file, compileScript(row.code));
  const module = (await import(/* @vite-ignore */ `${pathToFileURL(file).href}?v=${Date.now()}`)) as { default: Plugin['setup'] };
  // The same protection as for plugins: 10 errors in 5 minutes switch it off
  watchErrors(id, {
    failed: (error) => recordScriptError(row.id, { message: String(error) }),
    deactivated: (message) => disable(row.id, message),
  });
  await startPlugin({ id, name: row.name, version: '1.0.0', requires: {}, permissions: [] }, { setup: module.default });
}

/** Start the server scripts. Called once at start, after the plugins */
export async function loadServerScripts(): Promise<void> {
  if (safeMode() || !env.ALLOW_SERVER_SCRIPTS) return;
  fs.mkdirSync(serverScriptsDir(), { recursive: true });

  if (fs.existsSync(markerFile())) {
    const crashed = fs.readFileSync(markerFile(), 'utf8');
    fs.rmSync(markerFile(), { force: true });
    await disable(crashed, 'The server crashed while this script was starting');
  }

  const rows = await db.select().from(scripts)
    .where(and(eq(scripts.type, 'server'), eq(scripts.enabled, true)))
    .orderBy(asc(scripts.sortOrder), asc(scripts.createdAt));
  for (const row of rows) {
    fs.writeFileSync(markerFile(), row.id);
    try {
      await start(row);
    } catch (error) {
      unload(ownerOf(row.id));
      await disable(row.id, error instanceof Error ? error.message : String(error));
    }
    fs.rmSync(markerFile(), { force: true });
  }
}
