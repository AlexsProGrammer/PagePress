// `createTestSite` for the tests of plugins (`api/testing`): a real PagePress on a throwaway database,
// with the given plugins active. One site per test file

import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { FastifyInstance, InjectOptions } from 'fastify';

export interface TestSiteOptions {
  /** Folders of built plugins, in the order of their dependencies */
  plugins: string[];
}

export interface TestSite {
  /** For requests of other users */
  app: FastifyInstance;
  /** A request of a super admin to the admin API, such as `request('GET', '/x/shop/items')` */
  request: (method: NonNullable<InjectOptions['method']>, url: string, payload?: object) => Promise<{ status: number; data: unknown; error?: string }>;
  /** The HTML of a public page */
  visit: (url: string) => Promise<string>;
  /** Publish a page at `url` that holds one block */
  publishBlock: (url: string, block: string, props?: Record<string, unknown>) => Promise<void>;
  close: () => Promise<void>;
}

/** The content of a page with one block, as the builder stores it */
export function blockContent(block: string, props: Record<string, unknown> = {}) {
  const node = (type: string, extra: object) => ({
    type: { resolvedName: type }, props: {}, displayName: type, custom: {}, hidden: false, linkedNodes: {}, nodes: [], ...extra,
  });
  return {
    ROOT: node('Container', { isCanvas: true, nodes: ['block'] }),
    block: node(block, { isCanvas: false, parent: 'ROOT', props }),
  };
}

export async function createTestSite({ plugins }: TestSiteOptions): Promise<TestSite> {
  // The database is opened when app code is first imported, so the environment comes first
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pagepress-site-'));
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = path.join(dataDir, 'site.db');

  const { createTestApp, loginAs } = await import('./helpers.js');
  const { loadPlugins } = await import('../lib/plugins/loader.js');
  const { activatePlugin, listPlugins } = await import('../lib/plugins/lifecycle.js');
  const { pluginDir, ensurePluginsDir } = await import('../lib/plugins/paths.js');
  const { closeDatabase } = await import('../lib/db.js');

  const app = await createTestApp();
  const owner = await loginAs(app, 'super_admin');
  ensurePluginsDir();
  const ids: string[] = [];
  for (const folder of plugins) {
    const { id } = JSON.parse(await fsp.readFile(path.join(folder, 'plugin.json'), 'utf8')) as { id: string };
    await fsp.cp(folder, pluginDir(id), {
      recursive: true,
      filter: (source) => !source.includes(`${path.sep}node_modules`),
    });
    // A plugin folder of the checkout may rely on the package.json above it
    await fsp.writeFile(path.join(pluginDir(id), 'package.json'), '{ "type": "module" }\n');
    ids.push(id);
  }
  await loadPlugins();
  for (const id of ids) {
    await activatePlugin(id);
    await loadPlugins();
  }
  const failed = (await listPlugins()).filter((plugin) => plugin.status !== 'active');
  if (failed.length) throw new Error(failed.map((plugin) => `${plugin.id}: ${plugin.error}`).join('\n'));

  const request: TestSite['request'] = async (method, url, payload) => {
    const response = await app.inject({ method, url: `/pp-admin/api${url}`, cookies: owner.cookies, ...(payload ? { payload } : {}) });
    const body = response.json() as { data?: unknown; error?: string };
    return { status: response.statusCode, data: body.data, error: body.error };
  };

  return {
    app,
    request,
    visit: async (url) => (await app.inject({ method: 'GET', url })).body,
    publishBlock: async (url, block, props) => {
      const response = await request('POST', '/pages', {
        title: `Page ${randomUUID().slice(0, 8)}`, slug: url.replace(/^\//, ''), published: true,
        contentJson: blockContent(block, props),
      });
      if (response.status !== 201) throw new Error(`The page could not be published: ${response.error}`);
    },
    close: async () => {
      await app.close();
      closeDatabase();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
