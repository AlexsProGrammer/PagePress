// The shared blocks: one that fails, stored values that do not fit, scripts, `load`, and speed

import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineBlock, registerBlock, unregisterBlock, type BlockDefinition } from '@pagepress/blocks';
import { buildFullPage, renderContent, renderContentJSON } from '../lib/renderer.js';

type Json = Record<string, unknown>;

const node = (type: string, props: Json = {}, nodes: string[] = []): Json =>
  ({ type: { resolvedName: type }, props, nodes, linkedNodes: {} });

const tree = (children: Record<string, Json>) =>
  ({ ROOT: node('Container', {}, Object.keys(children)), ...children });

const context = (loggedIn: boolean) => ({
  site: {} as never,
  page: null,
  viewer: loggedIn ? { username: 'a', email: 'a@b.test', role: 'admin' } : null,
  item: null,
});

const added: string[] = [];

function add(name: string, extra: Partial<BlockDefinition>): void {
  registerBlock(defineBlock({
    name, version: 1, label: name, icon: 'Box', category: 'basic', palette: { id: name, description: '' },
    defaults: {}, schema: z.object({}), controls: {}, accepts: false, css: () => ({ root: {} }),
    View: ({ attrs }) => <div {...attrs}>ok</div>,
    ...extra,
  }));
  added.push(name);
}

afterEach(() => {
  added.splice(0).forEach(unregisterBlock);
  vi.restoreAllMocks();
});

describe('a block that fails', () => {
  const broken = () => add('test/broken', { View: () => { throw new Error('boom'); } });

  it('shows nothing to guests and leaves the rest of the page', () => {
    broken();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { html, personal } = renderContentJSON(tree({ a: node('test/broken'), b: node('Heading', { text: 'Still here' }) }), '', undefined, { context: context(false) });

    expect(html).toContain('Still here');
    expect(html).not.toContain('could not be shown');
    expect(html).not.toContain('boom');
    expect(personal).toBe(true);
  });

  it('tells a logged-in user', () => {
    broken();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { html } = renderContentJSON(tree({ a: node('test/broken') }), '', undefined, { context: context(true) });

    expect(html).toContain('could not be shown');
    expect(html).toContain('id="pp-a"');
  });

  it('is also caught when its CSS or its `load` fails or takes too long', async () => {
    add('test/css', { css: () => { throw new Error('css'); } });
    add('test/load', { load: () => Promise.reject(new Error('load')) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { html } = await renderContent(tree({ a: node('test/css'), b: node('test/load'), c: node('Text', { text: 'fine', htmlContent: '' }) }));

    expect(html).toContain('<p>fine</p>');
    expect(html).not.toContain('>ok<');
  });
});

describe('`load`, `script` and stored values', () => {
  it('gives the View what `load` returned, and adds the script once', async () => {
    add('test/data', {
      load: async (props) => `loaded ${String(props.n)}`,
      script: 'window.ppTest = 1;',
      View: ({ attrs, data }) => <div {...attrs}>{String(data)}</div>,
    });

    const result = await renderContent(tree({ a: node('test/data', { n: 1 }), b: node('test/data', { n: 2 }) }));

    expect(result.html).toContain('>loaded 1</div>');
    expect(result.html).toContain('>loaded 2</div>');
    expect(result.scripts).toEqual(['window.ppTest = 1;']);
    const page = buildFullPage({ title: 't', bodyHtml: result.html, css: result.css, scripts: result.scripts });
    expect(page).toContain('<script>window.ppTest = 1;</script>');
  });

  it('uses the default for an invalid value and logs it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { html } = renderContentJSON(tree({ a: node('Button', { text: { not: 'text' } }) }));

    expect(html).toContain('>Click me</button>');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('invalid value for "text"'));
  });
});

/** React's production build is what a server runs, and it is chosen when React is first loaded */
const BENCH = `
const { renderTreeSync } = await import(process.argv[1]);
const { allBlocks } = await import(process.argv[2]);
const blocks = allBlocks().filter((b) => b.name !== 'Container');
const node = (name, props, nodes = []) => ({ type: { resolvedName: name }, props, nodes });
const children = Object.fromEntries(Array.from({ length: 500 }, (_, i) =>
  ['n' + i, node(blocks[i % blocks.length].name, blocks[i % blocks.length].defaults)]));
const tree = { ROOT: node('Container', {}, Object.keys(children)), ...children };
const context = { env: { icon: () => null, sanitize: (html) => html } };
const times = Array.from({ length: 8 }, () => {
  const start = performance.now();
  renderTreeSync(tree, context);
  return performance.now() - start;
});
console.log(Math.min(...times));
`;

it('renders a page with 500 elements in less than 50 ms', () => {
  const require = createRequire(import.meta.url);
  const urls = ['@pagepress/blocks/server', '@pagepress/blocks'].map((name) => pathToFileURL(require.resolve(name)).href);
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', BENCH, ...urls], {
    env: { ...process.env, NODE_ENV: 'production' },
    encoding: 'utf8',
  });

  console.log(`500 elements: ${Number(out).toFixed(1)} ms`);
  // The fastest run, so that a busy machine does not fail the test
  expect(Number(out)).toBeGreaterThan(0);
  expect(Number(out)).toBeLessThan(50);
});
