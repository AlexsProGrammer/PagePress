// The blocks a user can add, and the column layouts of a section

import { createElement } from 'react';
import { Element } from '@craftjs/core';
import { Columns } from 'lucide-react';
import { allBlocks, getBlock, type BlockCategory, type BlockDefinition, type PaletteChild } from '@pagepress/blocks';
import { LucideByName } from '@/lib/lucide-by-name';
import { componentResolver, syncResolver } from '../resolver';
import { t } from '@/i18n';

// The blocks as the resolver has them: Craft.js does not know a block that is not the registered one
const { Section, Row, Column } = componentResolver;

export type { BlockCategory };

export interface BlockDef {
  id: string;
  icon: React.ElementType;
  label: string;
  description: string;
  category: BlockCategory;
  element: React.ReactElement;
}

export const CATEGORIES: ReadonlyArray<{ id: BlockCategory; label: string }> = [
  { id: 'layout', label: t('Layout') },
  { id: 'basic', label: t('Basic') },
  { id: 'media', label: t('Media') },
  { id: 'forms', label: t('Forms') },
  { id: 'advanced', label: t('Advanced') },
];

/** A block with what a new one already holds */
function element(name: string, props: Record<string, unknown>, children?: PaletteChild[], key?: number): React.ReactElement {
  const component: React.ElementType = componentResolver[name]!;
  const inside = children?.map((child, index) => element(child.block, child.props ?? {}, child.children, index));
  return getBlock(name)?.accepts === false
    ? createElement(component, { ...props, key })
    : <Element key={key} is={component} canvas {...props}>{inside}</Element>;
}

function entry(block: BlockDefinition): BlockDef {
  return {
    id: block.palette.id,
    icon: (iconProps: { className?: string }) => <LucideByName name={block.icon} {...iconProps} />,
    label: t(block.label),
    description: t(block.palette.description),
    category: block.category,
    element: element(block.name, block.palette.props ?? {}, block.palette.children),
  };
}

export const BLOCKS: BlockDef[] = allBlocks().map(entry);

/** A section with columns. Widths in `fr` share the row without wrapping */
const columns = (...widths: string[]) => (
  <Element is={Section} canvas minHeight="100px">
    <Element is={Row} canvas>
      {widths.map((width, index) => <Element key={index} is={Column} canvas width={width} />)}
    </Element>
  </Element>
);

export const SECTION_LAYOUTS: BlockDef[] = [
  { label: t('1 column'), element: <Element is={Section} canvas minHeight="100px" /> },
  { label: '1/2 + 1/2', element: columns('1fr', '1fr') },
  { label: '1/3 + 2/3', element: columns('1fr', '2fr') },
  { label: '2/3 + 1/3', element: columns('2fr', '1fr') },
  { label: t('3 columns'), element: columns('1fr', '1fr', '1fr') },
  { label: t('4 columns'), element: columns('1fr', '1fr', '1fr', '1fr') },
].map(({ label, element }, index) => ({
  id: `layout-${index}`,
  icon: Columns,
  label: t('Section: {{label}}', { label: label }),
  description: t('Section with a column layout'),
  category: 'layout' as const,
  element,
}));

export const ALL_BLOCKS: BlockDef[] = [...BLOCKS, ...SECTION_LAYOUTS];

/** Add the blocks of plugins, which were registered after the lists were made */
export function syncPluginBlocks(): void {
  syncResolver();
  for (const block of allBlocks()) {
    if (BLOCKS.some((known) => known.id === block.palette.id)) continue;
    const added = entry(block);
    BLOCKS.push(added);
    ALL_BLOCKS.push(added);
  }
}

/** The blocks this user may add, matching the search */
export function findBlocks(search: string, canWriteCode: boolean): BlockDef[] {
  const query = search.trim().toLowerCase();
  return ALL_BLOCKS.filter((block) => (canWriteCode || block.id !== 'html')
    && (!query || block.label.toLowerCase().includes(query) || block.description.toLowerCase().includes(query)));
}
