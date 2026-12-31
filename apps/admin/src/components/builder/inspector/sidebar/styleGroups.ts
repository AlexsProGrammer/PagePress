// The groups of the Style tab, what they edit and what the search finds them by

import {
  BREAKPOINT_LABELS, clearStyle, viewAt, NARROW_BREAKPOINTS,
  type BreakpointName, type StyleBag,
} from '@pagepress/types';
import type { AdvancedStyling } from '../styles/types';
import type { SetValue } from './SettingsGroup';
import { t } from '@/i18n';

export type StyleGroupId = 'layout' | 'spacing' | 'size' | 'text' | 'background' | 'border' | 'effects';

interface StyleGroup {
  id: StyleGroupId;
  title: string;
  keywords: string;
  categories: Array<keyof AdvancedStyling>;
  /** Of the layout, only these parts */
  keys?: string[];
}

export const STYLE_GROUPS: StyleGroup[] = [
  { id: 'layout', title: t('Layout'), categories: ['layout'], keys: ['display', 'flex', 'flexItem', 'position', 'overflow', 'overflowX', 'overflowY'], keywords: 'display flex grid direction wrap justify align gap position top right bottom left z-index overflow' },
  { id: 'spacing', title: t('Spacing'), categories: ['layout'], keys: ['margin', 'padding'], keywords: 'margin padding space' },
  { id: 'size', title: t('Size'), categories: ['layout'], keys: ['dimensions'], keywords: 'width height min max dimensions' },
  { id: 'text', title: t('Text'), categories: ['typography'], keywords: 'typography font family size weight style line height letter word spacing align color transform decoration text shadow' },
  { id: 'background', title: t('Background'), categories: ['background'], keywords: 'background color gradient image video overlay' },
  { id: 'border', title: t('Border'), categories: ['border', 'boxShadow'], keywords: 'border radius corner width style color box shadow' },
  { id: 'effects', title: t('Effects'), categories: ['transition', 'filter', 'backdropFilter', 'transform', 'effects'], keywords: 'blend mode clip path aspect ratio grid area sticky transition animation duration filter blur brightness contrast grayscale saturate hue invert sepia opacity backdrop transform translate rotate scale skew perspective origin' },
];

export function matches(search: string, ...texts: string[]): boolean {
  const needle = search.trim().toLowerCase();
  return !needle || texts.some((text) => text.toLowerCase().includes(needle));
}

type Plain = Record<string, unknown>;
const isPlain = (value: unknown): value is Plain => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The single values inside a styling, each with its path. A list, such as the shadows, is one value */
function leaves(value: unknown, path: string[]): Array<[string[], unknown]> {
  if (isPlain(value)) return Object.entries(value).flatMap(([key, item]) => leaves(item, [...path, key]));
  const empty = value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
  // Whether sides are linked is how they are edited, not a value of the page
  return empty || path.at(-1) === 'linked' ? [] : [[path, value]];
}

function groupLeaves(styling: Partial<AdvancedStyling>, group: StyleGroup): Array<[string[], unknown]> {
  return group.categories.flatMap((category) => leaves((styling as Plain)[category], [category]))
    .filter(([path]) => !group.keys || group.keys.includes(path[1]!));
}

function has(styling: unknown, path: string[]): boolean {
  let current = styling;
  for (const key of path) current = isPlain(current) ? current[key] : undefined;
  return current !== undefined && current !== null && current !== '';
}

/** The values the edited layer sets itself: the screen and the state that are shown */
export function ownLayer(bag: StyleBag, breakpoint: BreakpointName, pseudoState: string): unknown {
  const states = bag.pseudoStateStyling as Plain | undefined;
  if (breakpoint === 'desktop') return pseudoState === 'default' ? bag.advancedStyling : states?.[pseudoState];
  const entry = bag.breakpointStyling?.[breakpoint] as Plain | undefined;
  return pseudoState === 'default' ? entry : (entry?.pseudoStates as Plain | undefined)?.[pseudoState];
}

/** Whether the group has a value of its own on any screen or state */
export function hasChanges(bag: StyleBag, group: StyleGroup): boolean {
  const layers: unknown[] = [bag.advancedStyling, ...Object.values(bag.pseudoStateStyling ?? {})];
  for (const name of NARROW_BREAKPOINTS) {
    const entry = bag.breakpointStyling?.[name];
    if (entry) layers.push(entry, ...Object.values(entry.pseudoStates ?? {}));
  }
  return layers.some((layer) => layer !== undefined && groupLeaves(layer as Partial<AdvancedStyling>, group).length > 0);
}

/** Every value that is shown in this group, where it comes from, and how to take it back */
export function setValues(
  group: StyleGroup,
  options: {
    bag: StyleBag;
    classes: Array<{ name: string; styling: StyleBag }>;
    breakpoint: BreakpointName;
    pseudoState: string;
    write: (next: StyleBag) => void;
  },
): SetValue[] {
  const { bag, classes, breakpoint, pseudoState, write } = options;
  const shown = viewAt(bag, breakpoint, pseudoState) as Partial<AdvancedStyling>;
  const own = ownLayer(bag, breakpoint, pseudoState);
  const found = new Map<string, SetValue>();
  const label = (path: string[]) => (path[0] === 'layout' ? path.slice(1) : path).join(' › ');
  const text = (value: unknown) => (typeof value === 'object' ? 'set' : String(value));

  for (const [path, value] of groupLeaves(shown, group)) {
    const mine = has(own, path);
    // Desktop's normal state has nothing above it
    const larger = pseudoState !== 'default' && breakpoint === 'desktop' ? t('Normal state') : t('Larger screen');
    found.set(path.join('.'), {
      label: label(path),
      value: text(value),
      origin: mine ? (breakpoint === 'desktop' ? 'Element' : `Element, ${t(BREAKPOINT_LABELS[breakpoint])}`) : larger,
      reset: mine ? () => write(clearStyle(bag, breakpoint, pseudoState, path)) : undefined,
    });
  }
  // What the element does not set itself comes from its classes, and else from the theme
  for (const cls of classes) {
    for (const [path, value] of groupLeaves(viewAt(cls.styling, breakpoint, pseudoState) as Partial<AdvancedStyling>, group)) {
      if (!found.has(path.join('.'))) {
        found.set(path.join('.'), { label: label(path), value: text(value), origin: `Class .${cls.name}` });
      }
    }
  }
  return [...found.values()];
}
