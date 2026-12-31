// PagePress v0.0.46 - 2026-12-31
// Component resolver for Craft.js: every block of the registry, wrapped for the canvas

import { allBlocks } from '@pagepress/blocks';
import type { UserComponent } from '@craftjs/core';
import { craftAdapter } from './adapter/craftAdapter';
import { GlobalElement } from './components/GlobalElement';
import { MissingBlock } from './components/MissingBlock';
import { withCanvasDynamics } from './dynamic/withCanvasDynamics';

type Block = UserComponent<Record<string, unknown>>;

/** The blocks of PagePress. Code that adds one of them by name gets it typed */
type BuiltInName =
  | 'Container' | 'Section' | 'Row' | 'Column' | 'Div' | 'Text' | 'Heading' | 'Button' | 'Divider' | 'Spacer'
  | 'Icon' | 'IconBox' | 'Link' | 'List' | 'Image' | 'Video' | 'HTMLBlock';

const blocks = Object.fromEntries(
  allBlocks().map((block) => [block.name, withCanvasDynamics(craftAdapter(block)) as Block]),
);

/** Blocks registered after this module was loaded, those of plugins */
export function syncResolver(): void {
  for (const block of allBlocks()) {
    (componentResolver as Record<string, Block>)[block.name] ??= withCanvasDynamics(craftAdapter(block)) as Block;
  }
}

/**
 * Component resolver map for Craft.js Editor
 * Maps component names to their implementations
 */
export const componentResolver = {
  ...blocks,
  // A reference to a global element
  GlobalElement: withCanvasDynamics(GlobalElement) as Block,
  // Stands in for blocks this builder does not have
  MissingBlock: withCanvasDynamics(MissingBlock) as Block,
} as Record<BuiltInName | 'GlobalElement' | 'MissingBlock', Block> & Record<string, Block>;

/**
 * Type for component resolver
 */
export type ComponentResolver = typeof componentResolver;

/**
 * Component names
 */
export type ComponentName = BuiltInName | 'GlobalElement' | 'MissingBlock';
