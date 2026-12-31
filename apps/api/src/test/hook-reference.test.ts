// docs/plugins/hook-reference.md is made from the hook definitions. After a change of the hooks:
// `pnpm exec vitest run hook-reference --update`

import { it, expect } from 'vitest';
import { fileURLToPath } from 'url';
import { CORE_HOOKS } from '@pagepress/plugin-sdk';

it('keeps the hook reference in step with the code', async () => {
  const rows = CORE_HOOKS.map((hook) => `| \`${hook.name}\` | ${hook.kind} | ${hook.description} | ${hook.data} |`);
  const text = [
    '# Hook reference',
    '',
    '<!-- Made from packages/plugin-sdk/src/definitions.ts by apps/api/src/test/hook-reference.test.ts. Do not edit -->',
    '',
    '| Hook | Kind | When | Data |',
    '|---|---|---|---|',
    ...rows,
    '',
  ].join('\n').replace(/<head>|<body>/g, (tag) => `\`${tag}\``);
  await expect(text).toMatchFileSnapshot(fileURLToPath(new URL('../../../../docs/plugins/hook-reference.md', import.meta.url)));
});
