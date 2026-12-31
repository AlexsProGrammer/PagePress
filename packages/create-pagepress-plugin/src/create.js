// Writes a new plugin: a block, a settings page, a hook and a test, in TypeScript

import * as fs from 'node:fs';
import * as path from 'node:path';

export function idOf(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[-0-9]+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

function files(name, id) {
  const block = `${id}/hello`;
  return {
    'plugin.json': json({
      id, name, version: '0.1.0', description: `${name} for PagePress`, icon: 'sparkles',
      provides: { blocks: [block], adminPages: [], hooks: ['page.bodyEnd'] },
    }),
    'package.json': json({
      name: `pagepress-plugin-${id}`, version: '0.1.0', private: true, type: 'module', license: 'GPL-3.0-only',
      scripts: { dev: 'pagepress plugin dev', build: 'pagepress plugin build', test: 'vitest run', typecheck: 'tsc' },
      devDependencies: {
        '@pagepress/blocks': 'workspace:*', '@pagepress/cli': 'workspace:*', '@pagepress/plugin-sdk': 'workspace:*',
        '@types/react': '^19.2.0', api: 'workspace:*', react: '^19.3.1', typescript: '~5.9.3', vitest: '^4.0.18', zod: '^4.6.7',
      },
    }),
    'tsconfig.json': json({
      compilerOptions: {
        target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true,
        jsx: 'react-jsx', skipLibCheck: true,
      },
      include: ['src', 'test'],
    }),
    'vitest.config.ts': `import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['test/**/*.test.ts'] } });
`,
    'src/block.ts': `// The block, used by the server for public pages and by the admin in the builder
import type { createElement as CreateElement } from 'react';
import type { z as Zod } from 'zod';
import type { BlockDefinition } from '@pagepress/blocks';

export const helloBlock = (createElement: typeof CreateElement, z: typeof Zod): BlockDefinition => ({
  name: '${block}',
  version: 1,
  label: 'Hello',
  icon: 'sparkles',
  category: 'basic',
  palette: { id: '${id}-hello', description: 'A greeting of ${name.replace(/'/g, '’')}' },
  defaults: { text: 'Hello from your plugin' },
  schema: z.object({ text: z.string().optional() }),
  controls: { text: { type: 'text', label: 'Text' } },
  accepts: false,
  css: () => ({ root: {} }),
  View: ({ props, attrs, overlay }) => createElement('p', attrs, overlay, String(props.text ?? '')),
});
`,
    'src/server.ts': `import type { createElement } from 'react';
import type { z as Zod } from 'zod';
import type { Plugin } from '@pagepress/plugin-sdk';
import { helloBlock } from './block.js';

export default {
  setup(pp) {
    // The server hands over its own copies: a plugin cannot import packages of the server
    const react = pp.libs.react as { createElement: typeof createElement };
    const z = pp.libs.z as typeof Zod;

    // The settings page is made from this schema
    pp.settings.define(z.object({
      note: z.string().max(200).default('').meta({ title: 'Note', description: 'Added as a comment to every page' }),
    }));

    pp.blocks.register(helloBlock(react.createElement, z));

    // A hook: add something at the end of every public page
    pp.filters.on('page.bodyEnd', async (html) => {
      const { note } = await pp.settings.get();
      return note ? \`\${html}<!-- \${String(note).replace(/--/g, '')} -->\` : html;
    });
  },
} satisfies Plugin;
`,
    'src/admin.tsx': `import { createElement } from 'react';
import { z } from 'zod';
import { defineAdminPlugin } from '@pagepress/plugin-sdk/admin';
import { helloBlock } from './block.js';

export default defineAdminPlugin({
  setup(pp) {
    pp.blocks.register(helloBlock(createElement, z));
  },
});
`,
    'test/plugin.test.ts': `import { fileURLToPath } from 'node:url';
import { afterAll, expect, it } from 'vitest';
import { build } from '@pagepress/cli';
import { createTestSite } from 'api/testing';

const root = fileURLToPath(new URL('..', import.meta.url));
let close: (() => Promise<void>) | undefined;
afterAll(() => close?.());

it('shows its block on a public page', async () => {
  await build(root);
  const site = await createTestSite({ plugins: [root] });
  close = site.close;
  await site.publishBlock('/demo', '${block}', { text: 'It works' });
  expect(await site.visit('/demo')).toContain('It works');
});
`,
    'CHANGELOG.md': '# Changelog\n\n## 0.1.0\n\n- First version\n',
    '.gitignore': 'dist/\nnode_modules/\n*.zip\n',
    'README.md': `# ${name}\n\nSee docs/plugins/start.md of PagePress.\n`,
  };
}

/** Write the plugin into `folder`, which must not exist yet or be empty */
export function create(name, folder) {
  const id = idOf(name ?? '');
  if (id.length < 2) throw new Error('Give a name with at least two letters');
  if (fs.existsSync(folder) && fs.readdirSync(folder).length > 0) throw new Error(`${folder} is not empty`);
  for (const [file, content] of Object.entries(files(name.trim(), id))) {
    const target = path.join(folder, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return folder;
}
