// The renderer tests of the API use the default settings of the real blocks. This test keeps
// their copy up to date; `pnpm --filter admin export:block-defaults` writes it anew

import { expect, it } from 'vitest';
import { componentResolver } from '../resolver';

it('has the default settings of every block in the file the API tests use', async () => {
  const defaults = Object.fromEntries(
    Object.entries(componentResolver)
      // Neither is a block of its own: a stand-in, and a reference to a global element
      .filter(([name]) => name !== 'MissingBlock' && name !== 'GlobalElement')
      .map(([name, block]) => [name, (block as { craft?: { props?: object } }).craft?.props ?? {}]),
  );
  await expect(`${JSON.stringify(defaults, null, 2)}\n`)
    .toMatchFileSnapshot('../../../../../api/src/test/fixtures/block-defaults.json');
});
