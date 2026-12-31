// Building a plugin from its sources, and working on one against a PagePress checkout

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as esbuild from 'esbuild';
import { zip } from './zip.js';

/** What the admin provides through its import map, so it stays out of dist/admin.js */
const ADMIN_EXTERNAL = ['react', 'react/jsx-runtime', 'zod', '@pagepress/plugin-sdk/admin'];

const first = (root, names) => names.map((name) => path.join(root, name)).find((file) => fs.existsSync(file));

function manifestOf(root) {
  const file = path.join(root, 'plugin.json');
  if (!fs.existsSync(file)) throw new Error(`${root} has no plugin.json`);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(manifest.id ?? '')) throw new Error('plugin.json needs an "id" of lower case letters, digits and hyphens');
  if (typeof manifest.version !== 'string') throw new Error('plugin.json needs a "version"');
  return manifest;
}

async function compile(root) {
  const server = first(root, ['src/server.ts', 'src/server.tsx']);
  if (!server) throw new Error('src/server.ts is missing');
  const dist = path.join(root, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  const common = { bundle: true, format: 'esm', jsx: 'automatic', logLevel: 'warning', absWorkingDir: root };
  await esbuild.build({
    ...common, entryPoints: [server], outfile: path.join(dist, 'server.js'), platform: 'node', target: 'node22',
    // Packages written for CommonJS may still ask for parts of Node with require()
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
    // A font, for example, becomes a Uint8Array in the bundle
    loader: { '.ttf': 'binary' },
  });
  const admin = first(root, ['src/admin.tsx', 'src/admin.ts']);
  if (admin) {
    await esbuild.build({ ...common, entryPoints: [admin], outfile: path.join(dist, 'admin.js'), platform: 'browser', external: ADMIN_EXTERNAL });
  }
  const css = first(root, ['src/client.css']);
  if (css) fs.copyFileSync(css, path.join(dist, 'client.css'));
}

/** The files of a folder, as paths inside the archive */
function filesOf(root, name) {
  const target = path.join(root, name);
  if (!fs.existsSync(target)) return [];
  if (fs.statSync(target).isFile()) return [[name, fs.readFileSync(target)]];
  return fs.readdirSync(target).flatMap((entry) => filesOf(root, `${name}/${entry}`));
}

/** Compile the sources and write `<id>-<version>.zip` into the folder */
export async function build(folder) {
  const root = path.resolve(folder);
  const { id, version } = manifestOf(root);
  await compile(root);
  // A package.json makes dist/*.js ES modules; nothing else of the developer's one is needed
  const files = [
    ['package.json', Buffer.from('{ "type": "module" }\n')],
    ...['plugin.json', 'dist', 'migrations', 'CHANGELOG.md', 'README.md'].flatMap((name) => filesOf(root, name)),
  ];
  const archive = path.join(root, `${id}-${version}.zip`);
  fs.writeFileSync(archive, zip(files));
  return { id, version, zip: archive };
}

/** Link the folder of a plugin into data/plugins, so that the server reads it where it is */
export function link(folder, dataDir) {
  const root = path.resolve(folder);
  const { id } = manifestOf(root);
  const plugins = path.join(dataDir, 'plugins');
  const target = path.join(plugins, id);
  fs.mkdirSync(plugins, { recursive: true });
  const found = fs.lstatSync(target, { throwIfNoEntry: false });
  if (found && !found.isSymbolicLink()) throw new Error(`${target} exists and is not a link. Remove that plugin first`);
  if (found) fs.unlinkSync(target);
  fs.symlinkSync(root, target, 'junction');
  return target;
}

function findCheckout(from) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const file = path.join(dir, 'package.json');
    if (fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).name === 'pagepress') return dir;
    if (dir === path.dirname(dir)) return null;
  }
}

/** The newest change of the sources. Polled, so that no file watchers run out */
function changedAt(root) {
  const newest = (target) => {
    const found = fs.statSync(target, { throwIfNoEntry: false });
    if (!found) return 0;
    if (!found.isDirectory()) return found.mtimeMs;
    return Math.max(found.mtimeMs, ...fs.readdirSync(target).map((entry) => newest(path.join(target, entry))));
  };
  return Math.max(...['src', 'migrations', 'plugin.json'].map((name) => newest(path.join(root, name))));
}

export async function dev(folder, { data, pagepress } = {}) {
  const root = path.resolve(folder);
  const checkout = pagepress ? path.resolve(pagepress) : findCheckout(root) ?? findCheckout(process.cwd());
  if (!data && !checkout) throw new Error('No PagePress checkout found. Give --pagepress <dir> or --data <dir>');
  const dataDir = data ? path.resolve(data) : path.join(checkout, 'apps', 'api', 'data');
  const entry = checkout && path.join(checkout, 'apps', 'api', 'src', 'index.ts');

  await build(root);
  console.log(`Linked into ${link(root, dataDir)}`);
  console.log('Activate it once in the admin under Plugins. Press Ctrl+C to stop.');

  /** `pnpm dev` restarts the server when this file changes */
  const restart = () => {
    if (entry && fs.existsSync(entry)) fs.utimesSync(entry, new Date(), new Date());
  };
  restart();

  let seen = changedAt(root);
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    const now = changedAt(root);
    if (now === seen) continue;
    seen = now;
    try {
      await build(root);
      restart();
      console.log(`Rebuilt at ${new Date().toLocaleTimeString()}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
    }
  }
}
