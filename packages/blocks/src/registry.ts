import type { BlockDefinition } from './define.js';

const blocks = new Map<string, BlockDefinition>();

export function registerBlock(block: BlockDefinition): void {
  if (blocks.has(block.name)) throw new Error(`Block "${block.name}" is registered twice`);
  blocks.set(block.name, block);
}

/** Only for tests */
export function unregisterBlock(name: string): void {
  blocks.delete(name);
}

export function getBlock(name: string): BlockDefinition | undefined {
  return blocks.get(name);
}

/** In the order of the list of elements */
export function allBlocks(): BlockDefinition[] {
  return [...blocks.values()];
}
