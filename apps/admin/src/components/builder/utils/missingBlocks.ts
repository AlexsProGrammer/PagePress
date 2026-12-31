// PagePress v0.0.24 - 2026-12-30
// Blocks a page uses but this builder does not have.
// Craft.js cannot load them, so they are swapped for a placeholder while editing
// and swapped back whenever content leaves the editor.

import type { SerializedNode, SerializedNodes } from '@craftjs/core';
import { mergeElementMetadata } from '@pagepress/types';
import { getBlock, upgradeProps } from '@pagepress/blocks';

const PLACEHOLDER = 'MissingBlock';

/** Names Craft.js resolves itself */
const BUILT_IN = ['Canvas', 'Element'];

export interface MissingBlockData {
  type: SerializedNode['type'];
  displayName: string;
}

function resolvedName(type: SerializedNode['type']): string | null {
  return typeof type === 'object' && type !== null && 'resolvedName' in type ? type.resolvedName : null;
}

/** Stored content as the editor loads it: old metadata moved, unknown blocks swapped out */
export function maskUnknownBlocks(nodes: SerializedNodes, resolver: object): SerializedNodes {
  return Object.fromEntries(
    Object.entries(nodes).map(([id, stored]) => {
      let node = stored.props ? { ...stored, props: mergeElementMetadata(stored.props) } : stored;
      // A block whose stored props have an older form gets the current one
      const block = getBlock(resolvedName(node.type) ?? '');
      const version = Number(node.custom?.blockVersion ?? 1);
      if (block?.upgrade && version < block.version) {
        node = { ...node, props: upgradeProps(block, node.props, version), custom: { ...node.custom, blockVersion: block.version } };
      }
      // A string type is a plain DOM element, which needs no resolver
      const name = resolvedName(node.type);
      if (name === null || BUILT_IN.includes(name) || Object.hasOwn(resolver, name)) return [id, node];

      const missingBlock: MissingBlockData = { type: node.type, displayName: node.displayName };
      return [id, { ...node, type: { resolvedName: PLACEHOLDER }, custom: { ...node.custom, missingBlock } }];
    }),
  );
}

export function restoreNode(node: SerializedNode): SerializedNode {
  const missing = node.custom?.missingBlock as MissingBlockData | undefined;
  if (resolvedName(node.type) !== PLACEHOLDER || !missing) return node;

  const custom = { ...node.custom };
  delete custom.missingBlock;
  return { ...node, type: missing.type, displayName: missing.displayName, custom };
}

/** The content of the editor as it is stored, with unknown blocks as they were */
export function serializeEditor(query: { serialize: () => string }): SerializedNodes {
  const nodes = JSON.parse(query.serialize()) as SerializedNodes;
  return Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, restoreNode(node)]));
}
