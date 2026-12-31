// The blocks a user can add, and the column layouts of a section

import { Element } from '@craftjs/core';
import {
  Box, Circle, Code2, Columns, Heading1, Image as ImageIcon, LayoutDashboard, LayoutGrid, Link2,
  ListOrdered, Minus, MousePointer2, MoveVertical, Rows, Square, Type, Video,
} from 'lucide-react';
import { componentResolver } from '../resolver';

// The blocks as the resolver has them: Craft.js does not know a block that is not the registered one
const {
  Container, Text, Heading, Image: BuilderImage, Button: BuilderButton, HTMLBlock,
  Section, Row, Column, Div, Divider, Spacer, Icon, IconBox, Link, List, Video: BuilderVideo,
} = componentResolver;

export type BlockCategory = 'layout' | 'basic' | 'media' | 'advanced';

export interface BlockDef {
  id: string;
  icon: React.ElementType;
  label: string;
  description: string;
  category: BlockCategory;
  element: React.ReactElement;
}

export const CATEGORIES: ReadonlyArray<{ id: BlockCategory; label: string }> = [
  { id: 'layout', label: 'Layout' },
  { id: 'basic', label: 'Basic' },
  { id: 'media', label: 'Media' },
  { id: 'advanced', label: 'Advanced' },
];

export const BLOCKS: BlockDef[] = [
  { id: 'container', icon: Box, label: 'Container', description: 'Flex/Grid layout wrapper', category: 'layout', element: <Element is={Container} canvas /> },
  { id: 'section', icon: LayoutDashboard, label: 'Section', description: 'Full-width page section', category: 'layout', element: <Element is={Section} canvas /> },
  { id: 'row', icon: Columns, label: 'Row', description: 'Horizontal flex container', category: 'layout', element: <Element is={Row} canvas /> },
  { id: 'column', icon: Rows, label: 'Column', description: 'Flex column item', category: 'layout', element: <Element is={Column} canvas /> },
  { id: 'div', icon: Square, label: 'Div', description: 'Generic wrapper block', category: 'layout', element: <Element is={Div} canvas /> },
  { id: 'text', icon: Type, label: 'Text', description: 'Paragraph text block', category: 'basic', element: <Text text="Edit this text" /> },
  { id: 'heading', icon: Heading1, label: 'Heading', description: 'H1-H6 heading', category: 'basic', element: <Heading text="Heading" /> },
  { id: 'button', icon: MousePointer2, label: 'Button', description: 'Interactive button', category: 'basic', element: <BuilderButton text="Click me" /> },
  { id: 'divider', icon: Minus, label: 'Divider', description: 'Horizontal line separator', category: 'basic', element: <Divider /> },
  { id: 'spacer', icon: MoveVertical, label: 'Spacer', description: 'Vertical spacing block', category: 'basic', element: <Spacer height="40px" /> },
  { id: 'icon', icon: Circle, label: 'Icon', description: 'Lucide icon display', category: 'basic', element: <Icon iconName="Star" /> },
  { id: 'iconbox', icon: LayoutGrid, label: 'Icon Box', description: 'Icon with title and text', category: 'basic', element: <IconBox iconName="Star" heading="Feature Title" /> },
  { id: 'link', icon: Link2, label: 'Link', description: 'Styled anchor link', category: 'basic', element: <Link text="Click here" href="#" /> },
  { id: 'list', icon: ListOrdered, label: 'List', description: 'Bullet or numbered list', category: 'basic', element: <List /> },
  { id: 'image', icon: ImageIcon, label: 'Image', description: 'Image with options', category: 'media', element: <BuilderImage /> },
  { id: 'video', icon: Video, label: 'Video', description: 'YouTube/Vimeo/MP4 embed', category: 'media', element: <BuilderVideo /> },
  { id: 'html', icon: Code2, label: 'Code Block', description: 'Custom HTML/CSS/JS', category: 'advanced', element: <HTMLBlock /> },
];

/** A section with columns. Widths in `fr` share the row without wrapping */
const columns = (...widths: string[]) => (
  <Element is={Section} canvas minHeight="100px">
    <Element is={Row} canvas>
      {widths.map((width, index) => <Element key={index} is={Column} canvas width={width} />)}
    </Element>
  </Element>
);

export const SECTION_LAYOUTS: BlockDef[] = [
  { label: '1 column', element: <Element is={Section} canvas minHeight="100px" /> },
  { label: '1/2 + 1/2', element: columns('1fr', '1fr') },
  { label: '1/3 + 2/3', element: columns('1fr', '2fr') },
  { label: '2/3 + 1/3', element: columns('2fr', '1fr') },
  { label: '3 columns', element: columns('1fr', '1fr', '1fr') },
  { label: '4 columns', element: columns('1fr', '1fr', '1fr', '1fr') },
].map(({ label, element }, index) => ({
  id: `layout-${index}`,
  icon: Columns,
  label: `Section: ${label}`,
  description: 'Section with a column layout',
  category: 'layout' as const,
  element,
}));

export const ALL_BLOCKS: BlockDef[] = [...BLOCKS, ...SECTION_LAYOUTS];

/** The blocks this user may add, matching the search */
export function findBlocks(search: string, canWriteCode: boolean): BlockDef[] {
  const query = search.trim().toLowerCase();
  return ALL_BLOCKS.filter((block) => (canWriteCode || block.id !== 'html')
    && (!query || block.label.toLowerCase().includes(query) || block.description.toLowerCase().includes(query)));
}
