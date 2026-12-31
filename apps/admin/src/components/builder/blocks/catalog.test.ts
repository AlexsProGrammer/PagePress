// The list of elements comes from the registry

import { expect, it } from 'vitest';
import { allBlocks } from '@pagepress/blocks';
import { hasLucideIcon } from '@/lib/lucide-by-name';
import { componentResolver } from '../resolver';
import { BLOCKS } from './catalog';

it('lists every block of the registry, with an icon that exists', () => {
  expect(BLOCKS.map((block) => block.id)).toEqual(allBlocks().map((block) => block.palette.id));
  for (const block of allBlocks()) {
    expect(componentResolver[block.name], block.name).toBeDefined();
    expect(hasLucideIcon(block.icon), `${block.name}: ${block.icon}`).toBe(true);
  }
});
