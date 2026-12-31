// What needs a real server process: the restart, a plugin that ends the process, and the restore of
// the backup when activating or updating fails

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { createServer } from 'net';
import { fileURLToPath } from 'url';
import { fixtureFiles, zipOf } from './plugin-helpers.js';

const API_ROOT = fileURLToPath(new URL('../..', import.meta.url));

let dataDir: string;
let port: number;
let server: ChildProcess;
let log = '';
let cookie = '';
/** The exit codes of the starts that ended by themselves */
const exits: Array<number | null> = [];
let stopped = false;

/** Start the server, and start it again when it ends, as a container does */
function supervise(): void {
  server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: API_ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      DATABASE_URL: path.join(dataDir, 'test.db'),
      SETUP_TOKEN: 'plugin-setup-token',
      ALLOW_SERVER_SCRIPTS: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout?.on('data', (chunk) => { log += chunk; });
  server.stderr?.on('data', (chunk) => { log += chunk; });
  server.on('exit', (code) => {
    if (stopped) return;
    exits.push(code);
    if (exits.length < 20) supervise();
  });
}

const url = (route: string) => `http://127.0.0.1:${port}${route}`;

async function request(route: string, init: RequestInit = {}): Promise<{ status: number; body: any }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const response = await fetch(url(`/pp-admin/api${route}`), { ...init, headers: { cookie, ...init.headers } });
  const set = response.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0]!;
  return { status: response.status, body: await response.json().catch(() => null) };
}

const json = (body: object): RequestInit => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

async function until<T>(what: string, check: () => Promise<T | false | undefined>): Promise<T> {
  const end = Date.now() + 60_000;
  while (Date.now() < end) {
    const result = await check().catch(() => undefined);
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for ${what}. Server log:\n${log.slice(-4000)}`);
}

const plugin = async (id: string) => (await request('/plugins')).body.data.plugins.find((p: { id: string }) => p.id === id);

/** Wait until the server is back and the plugin is done with what waits */
const settled = (id: string, restarts: number) => until(`the restart for ${id}`, async () => {
  if (exits.length < restarts) return false;
  const found = await plugin(id);
  return found && !found.restartPending ? found : false;
});

function upload(route: string, files: Record<string, string>) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(zipOf(files))]), 'plugin.zip');
  return request(`${route}?acceptFullAccess=true`, { method: 'POST', body: form });
}

const install = async (id: string) => expect((await upload('/plugins', fixtureFiles(id))).status).toBe(201);

async function siteAndAdminWork(): Promise<void> {
  expect((await fetch(url('/'))).status).toBeLessThan(500);
  expect((await request('/auth/me')).status).toBe(200);
}

beforeAll(async () => {
  dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pagepress-plugins-'));
  port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port: free } = probe.address() as { port: number };
      probe.close(() => resolve(free));
    });
  });
  supervise();
  await until('the server', async () => (await request('/health')).status === 200);
  const registered = await request('/auth/register', json({
    username: 'owner', email: 'owner@example.test', password: 'Test-Password-1', setupToken: 'plugin-setup-token',
  }));
  expect(registered.status, JSON.stringify(registered.body)).toBeLessThan(300);
  if ((await request('/auth/me')).status !== 200) {
    await request('/auth/login', json({ identifier: 'owner', password: 'Test-Password-1' }));
  }
}, 90_000);

afterAll(async () => {
  stopped = true;
  server.kill('SIGKILL');
  await fsp.rm(dataDir, { recursive: true, force: true });
});

describe('a real server', () => {
  it('restarts to activate a plugin', async () => {
    await install('good');
    expect((await request('/plugins/good/activate', json({}))).status).toBe(200);
    expect(await settled('good', 1)).toMatchObject({ status: 'active', loaded: true, error: null });
    expect(exits).toEqual([75]);
    expect((await request('/x/good/items', json({ title: 'Kept' }))).status).toBe(200);
  }, 90_000);

  it('turns off a plugin that ends the process, and comes back', async () => {
    await install('crash');
    const before = exits.length;
    await request('/plugins/crash/activate', json({}));
    const found = await settled('crash', before + 2);
    expect(found).toMatchObject({ status: 'error', loaded: false, error: expect.stringContaining('crashed') });
    expect(exits.slice(before)).toEqual([75, 1]);
    expect(await plugin('good')).toMatchObject({ status: 'active', loaded: true });
    await siteAndAdminWork();
  }, 90_000);

  it('restores the backup when a migration fails', async () => {
    await install('broken-migration');
    const before = exits.length;
    await request('/plugins/broken-migration/activate', json({}));
    const found = await settled('broken-migration', before + 2);
    expect(found).toMatchObject({ status: 'error', error: expect.stringContaining('002_broken.sql') });
    // The table of the first migration is gone again with the restore
    expect((await request('/plugins/broken-migration/data')).body.data.tables).toEqual([]);
    expect((await request('/x/good/items')).body.data).toHaveLength(1);
    await siteAndAdminWork();
  }, 90_000);

  it('goes back to the old version when an update fails', async () => {
    const files = fixtureFiles('good');
    const before = exits.length;
    const update = await upload('/plugins/good/update', {
      ...files,
      'plugin.json': files['plugin.json']!.replace('1.0.0', '1.1.0'),
      'migrations/002_more.sql': 'ALTER TABLE `plg_good_items` ADD `note` text;\nNOT SQL;\n',
    });
    expect(update.status).toBe(200);
    const found = await settled('good', before + 2);
    expect(found).toMatchObject({ version: '1.0.0', status: 'active', loaded: true, error: expect.stringContaining('update failed') });
    expect((await request('/x/good/items')).body.data).toEqual([{ id: 1, title: 'Kept' }]);
    expect(fs.existsSync(path.join(dataDir, 'plugins/good/migrations/002_more.sql'))).toBe(false);
    await siteAndAdminWork();
  }, 90_000);

  it('is back after a server script ended it, with the script switched off', async () => {
    const before = exits.length;
    const created = await request('/scripts', json({ name: 'Crash', type: 'server', code: 'process.exit(1);', enabled: true }));
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const found = await until('the script to be off', async () => {
      if (exits.length < before + 2) return false;
      const script = (await request(`/scripts/${created.body.data.id}`)).body.data.script;
      return script.enabled ? false : script;
    });
    expect(found.lastError.message).toContain('crashed');
    expect(exits.slice(before)).toEqual([75, 1]);
    await siteAndAdminWork();
  }, 90_000);
});
