import { elementCss } from '@pagepress/blocks';
// Layered styling: narrower screens store only what differs, classes apply by ID, and the
// "Visible on" setting. These are pure functions, so no database is needed

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BREAKPOINT_WIDTHS,
  editStyle,
  hiddenDevicesWithSetting,
  orderClassesForCss,
  overridesLarger,
  resetStyle,
  clearStyle,
  resolveClassRefs,
  sanitizeClassName,
  styleProblem,
  viewAt,
  classesCss,
  type StyleBag,
  type StyleClass,
} from '@pagepress/types';

const WIDTHS = DEFAULT_BREAKPOINT_WIDTHS;
const LAYOUT_PADDING = { top: '10px', right: '10px', bottom: '10px', left: '10px', linked: false };

function cls(id: string, name: string, styling: StyleBag = {}): StyleClass {
  return { id, name, label: name, category: 'custom', styling, createdAt: '', updatedAt: '' };
}

/** The CSS an element gets from a bag, as the renderer writes it */
function cssOf(bag: StyleBag): string {
  return elementCss('#el', 'Div', { ...bag }, { breakpoints: WIDTHS });
}

/** The part of the CSS inside the media query of one screen */
function mediaOf(css: string, maxWidth: number): string {
  const start = css.indexOf(`@media (max-width: ${maxWidth}px)`);
  return start < 0 ? '' : css.slice(start);
}

describe('narrower screens store only the values they change', () => {
  it('stores the changed value, not the whole group', () => {
    const desktop: StyleBag = { advancedStyling: { layout: { padding: LAYOUT_PADDING } } };
    const shown = viewAt(desktop, 'mobile').layout!;
    const bag = editStyle(desktop, {
      breakpoint: 'mobile', pseudoState: 'default', category: 'layout',
      value: { ...shown, padding: { ...LAYOUT_PADDING, top: '4px' } },
    });

    expect(bag.breakpointStyling).toEqual({ mobile: { layout: { padding: { top: '4px' } } } });
  });

  it('stores nothing for a value that equals the larger screen', () => {
    const desktop: StyleBag = { advancedStyling: { layout: { padding: LAYOUT_PADDING } } };
    const bag = editStyle(desktop, {
      breakpoint: 'tablet', pseudoState: 'default', category: 'layout',
      value: viewAt(desktop, 'tablet').layout,
    });
    expect(bag.breakpointStyling).toBeUndefined();
  });

  it('keeps its own top while a later desktop change of the left padding reaches it', () => {
    let bag: StyleBag = { advancedStyling: { layout: { padding: LAYOUT_PADDING } } };
    const shown = viewAt(bag, 'mobile').layout!;
    bag = editStyle(bag, {
      breakpoint: 'mobile', pseudoState: 'default', category: 'layout',
      value: { ...shown, padding: { ...LAYOUT_PADDING, top: '4px' } },
    });
    // Later, the desktop base changes its left padding
    bag = editStyle(bag, {
      breakpoint: 'desktop', pseudoState: 'default', category: 'layout',
      value: { padding: { ...LAYOUT_PADDING, left: '30px' } },
    });

    const mobile = mediaOf(cssOf(bag), 768);
    expect(mobile).toContain('padding-top: 4px;');
    expect(mobile).toContain('padding-left: 30px;');
    expect(mobile).not.toContain('padding-top: 10px;');
  });

  it('falls back to the larger screen again after a reset', () => {
    let bag: StyleBag = { advancedStyling: { layout: { padding: LAYOUT_PADDING } } };
    bag = editStyle(bag, {
      breakpoint: 'tablet', pseudoState: 'default', category: 'layout',
      value: { padding: { ...LAYOUT_PADDING, top: '1px' } },
    });
    expect(overridesLarger(bag, 'tablet', 'default', ['layout', 'padding', 'top'])).toBe(true);

    const reset = resetStyle(bag, 'tablet', 'default', ['layout', 'padding', 'top']);
    expect(reset.breakpointStyling).toBeUndefined();
    expect(viewAt(reset, 'tablet').layout?.padding?.top).toBe('10px');
  });

  it('takes back a value on desktop and in a desktop state too', () => {
    const bag = {
      advancedStyling: { layout: { display: 'flex' as const } },
      pseudoStateStyling: { hover: { layout: { display: 'grid' as const } } },
    };
    expect(clearStyle(bag, 'desktop', 'default', ['layout', 'display']).advancedStyling).toEqual({});
    expect(clearStyle(bag, 'desktop', 'hover', ['layout', 'display']).pseudoStateStyling).toEqual({});
  });

  it('applies a tablet value on a phone too, through the wider query', () => {
    let bag: StyleBag = { advancedStyling: { typography: { textAlign: 'left' } } };
    bag = editStyle(bag, {
      breakpoint: 'tablet', pseudoState: 'default', category: 'typography',
      value: { textAlign: 'center' },
    });
    expect(mediaOf(cssOf(bag), 992)).toContain('text-align: center;');
    expect(mediaOf(cssOf(bag), 768)).toBe('');
  });

  it('writes states of a narrower screen on top of its base, not over the desktop state', () => {
    const bag = editStyle({ advancedStyling: { background: { type: 'color', color: '#fff' } } }, {
      breakpoint: 'mobile', pseudoState: 'hover', category: 'background',
      value: { type: 'color', color: '#eee' },
    });
    expect(bag.breakpointStyling?.mobile?.pseudoStates).toEqual({ hover: { background: { color: '#eee' } } });
  });
});

describe('class ordering and resolution', () => {
  const a = cls('id-a', 'a');
  const b = cls('id-b', 'b');
  const c = cls('id-c', 'c');

  it('writes a later class of an element after the earlier one', () => {
    expect(orderClassesForCss([[a, b], [b, c]]).map((x) => x.name)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the order of first use when there is nothing to order', () => {
    expect(orderClassesForCss([[c], [a, b]]).map((x) => x.name)).toEqual(['c', 'a', 'b']);
  });

  it('still returns every class when the elements disagree', () => {
    expect(orderClassesForCss([[a, b], [b, a]]).map((x) => x.name).sort()).toEqual(['a', 'b']);
  });

  it('writes the CSS of a class by its name', () => {
    const css = classesCss([[cls('x', 'card', { advancedStyling: { layout: { display: 'flex' } } })]], WIDTHS);
    expect(css).toContain('.card {\n  display: flex;\n}');
  });

  it('turns an ID into the name, and keeps a name from before the classes were stored', () => {
    const card = cls('8f1c2b3a-1111-4222-8333-944455556666', 'card');
    const props = { metadata: { elementId: 'x', appliedClasses: [card.id, 'legacy'] } };
    const { props: named, used } = resolveClassRefs(props, [card]);

    expect((named.metadata as { appliedClasses: string[] }).appliedClasses).toEqual(['card', 'legacy']);
    expect(used).toEqual([card]);
    // The input is not changed
    expect(props.metadata.appliedClasses).toEqual([card.id, 'legacy']);
  });

  it('drops the ID of a class that was deleted', () => {
    const props = { metadata: { appliedClasses: ['8f1c2b3a-1111-4222-8333-944455556666'] } };
    expect((resolveClassRefs(props, []).props.metadata as { appliedClasses: string[] }).appliedClasses).toEqual([]);
  });
});

describe('class names and values', () => {
  it('turns any text into a valid class name', () => {
    expect(sanitizeClassName('Primary Button!')).toBe('primary-button');
    expect(sanitizeClassName('1st card')).toBe('c-1st-card');
    expect(sanitizeClassName('!!!')).toBe('');
  });

  it('refuses a style value that could leave its declaration', () => {
    expect(styleProblem({ layout: { display: 'flex' } })).toBeNull();
    expect(styleProblem({ layout: { width: '4px' }, border: { radius: { topLeft: '2px' } } })).toBeNull();
    expect(styleProblem({ typography: { color: 'red} body { display: none' } })).not.toBeNull();
    expect(styleProblem({ background: { image: { url: 'url(x)' } } })).not.toBeNull();
    expect(styleProblem({ layout: { width: Number.NaN } })).not.toBeNull();
    expect(styleProblem({ typography: { color: 'red /* comment' } })).not.toBeNull();
  });
});

describe('"Visible on"', () => {
  it('hides on the devices switched off, with the devices of the conditions', () => {
    const ctx = { loggedIn: false, role: 'visitor', isHomepage: false };
    expect(hiddenDevicesWithSetting(undefined, ctx, ['mobile'])).toEqual(['mobile']);
    expect(hiddenDevicesWithSetting(undefined, ctx, undefined)).toEqual([]);
    expect(hiddenDevicesWithSetting(undefined, ctx, ['phone', 'tablet'])).toEqual(['tablet']);
  });
});
