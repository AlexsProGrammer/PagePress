// PagePress v0.0.9 - 2025-12-04
// Element Settings Sidebar Types - Complete Bricks-style implementation

import { generateElementId, type Device } from '@pagepress/types';

export { generateElementId };

import type { AdvancedStyling, PseudoClass } from '../styles/types';
import { t } from '@/i18n';
export type { AdvancedStyling, PseudoClass };

/**
 * Element metadata stored with each component
 */
export interface ElementMetadata {
  /** Custom display name (e.g., "HeaderContainer" for a Div) */
  customName?: string;
  /** Unique element ID (auto-generated, readonly) */
  elementId: string;
  /** Applied classes: their IDs. A name from before the classes were stored is kept as it is */
  appliedClasses: string[];
  /** Devices on which the element is hidden, under "Visible on" */
  hiddenOn?: Device[];
  /** Custom HTML attributes (name/value pairs) */
  customAttributes?: CustomAttribute[];
  /** Custom CSS for this element */
  customCSS?: string;
}

/**
 * Custom HTML attribute
 */
export interface CustomAttribute {
  id: string;
  name: string;
  value: string;
}

/**
 * Available pseudo-classes with labels
 */
export const PSEUDO_CLASS_OPTIONS: { value: PseudoClass; label: string }[] = [
  { value: 'default', label: t('Default') },
  { value: 'hover', label: ':hover' },
  { value: 'active', label: ':active' },
  { value: 'focus', label: ':focus' },
  { value: 'focus-within', label: ':focus-within' },
  { value: 'focus-visible', label: ':focus-visible' },
  { value: 'visited', label: ':visited' },
  { value: 'disabled', label: ':disabled' },
  { value: 'first-child', label: ':first-child' },
  { value: 'last-child', label: ':last-child' },
  { value: 'before', label: '::before' },
  { value: 'after', label: '::after' },
];

/**
 * Property source indicator for class inheritance
 */
export type PropertySource = 'default' | 'class' | 'user' | 'global';

/**
 * Result of style source check
 */
export interface StyleSourceResult {
  source: PropertySource;
  isResponsive: boolean;
}

/**
 * Property with source tracking
 */
export interface TrackedProperty<T> {
  value: T;
  source: PropertySource;
  className?: string;
}

/**
 * Default element metadata
 */
export function createDefaultMetadata(): ElementMetadata {
  return {
    elementId: generateElementId(),
    appliedClasses: [],
    customAttributes: [],
    customCSS: '',
  };
}


/**
 * Generate a unique attribute ID
 */
export function generateAttributeId(): string {
  return `attr-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
}

/**
 * Component type to display name mapping
 */
export const COMPONENT_TYPE_LABELS: Record<string, string> = {
  Container: t('Container'),
  Div: t('Div'),
  Section: t('Section'),
  Row: t('Row'),
  Column: t('Column'),
  Text: t('Text'),
  Heading: t('Heading'),
  Paragraph: t('Paragraph'),
  Image: t('Image'),
  Video: t('Video'),
  Button: t('Button'),
  Link: t('Link'),
  TextLink: t('Text Link'),
  Icon: t('Icon'),
  IconBox: t('Icon Box'),
  Divider: t('Divider'),
  Spacer: t('Spacer'),
  List: t('List'),
  HTMLBlock: 'HTML Block',
  'Code Block': t('Code Block'),
};

/**
 * Get badge color for component type
 */
export function getComponentBadgeColor(componentType: string): string {
  const layoutComponents = ['Container', 'Div', 'Section', 'Row', 'Column'];
  const textComponents = ['Text', 'Heading', 'Paragraph', 'Link', 'TextLink'];
  const mediaComponents = ['Image', 'Video', 'Icon', 'IconBox'];
  const interactiveComponents = ['Button'];
  const codeComponents = ['HTMLBlock', t('Code Block')];
  const utilityComponents = ['Divider', 'Spacer', 'List'];

  if (layoutComponents.includes(componentType)) return 'bg-blue-500/20 text-blue-800 dark:text-blue-400 border-blue-500/30';
  if (textComponents.includes(componentType)) return 'bg-green-500/20 text-green-800 dark:text-green-400 border-green-500/30';
  if (mediaComponents.includes(componentType)) return 'bg-purple-500/20 text-purple-800 dark:text-purple-400 border-purple-500/30';
  if (interactiveComponents.includes(componentType)) return 'bg-orange-500/20 text-orange-800 dark:text-orange-400 border-orange-500/30';
  if (codeComponents.includes(componentType)) return 'bg-gray-500/20 text-gray-800 dark:text-gray-400 border-gray-500/30';
  if (utilityComponents.includes(componentType)) return 'bg-cyan-500/20 text-cyan-800 dark:text-cyan-400 border-cyan-500/30';

  return 'bg-slate-500/20 text-slate-800 dark:text-slate-400 border-slate-500/30';
}

/**
 * Check if a component should have typography settings
 */
export function hasTypographySettings(componentType: string): boolean {
  const typographyComponents = ['Text', 'Heading', 'Paragraph', 'Button', 'Link', 'TextLink', 'List', 'IconBox'];
  return typographyComponents.includes(componentType);
}
