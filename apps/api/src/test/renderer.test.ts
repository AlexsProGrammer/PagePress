// The public renderer, for every block with the default settings the builder gives it

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseDocument } from 'htmlparser2';
import { BLOCK_RULES } from '@pagepress/types';
import { buildFullPage, renderContentJSON } from '../lib/renderer.js';

type Json = Record<string, unknown>;

/** Written by the admin's blockDefaults test from the real blocks */
const DEFAULTS: Record<string, Json> = JSON.parse(
  readFileSync(new URL('./fixtures/block-defaults.json', import.meta.url), 'utf8'),
);

function node(type: string, props: Json, nodes: string[] = [], parent = 'ROOT'): Json {
  return { type: { resolvedName: type }, props, nodes, linkedNodes: {}, parent };
}

/** A page with one element on it */
function render(type: string, props: Json = {}) {
  return renderContentJSON({
    ROOT: node('Container', {}, ['el']),
    el: node(type, { ...DEFAULTS[type], ...props }),
  });
}

/** The declarations of the element's own rules, later ones winning */
function styleOf(css: string, selector = '#pp-el'): Record<string, string> {
  const style: Record<string, string> = {};
  // Only rules at the top level: those inside @media are indented or follow their "{"
  for (const [, ruleSelector, body] of css.replace(/@media[^{]*\{[\s\S]*?\n\}\n\}/g, '').matchAll(/^(\S[^\n{]*) \{\n([\s\S]*?)^\}/gm)) {
    if (ruleSelector !== selector) continue;
    for (const line of body!.trim().split('\n')) {
      const [property, ...value] = line.trim().replace(/;$/, '').split(': ');
      style[property!] = value.join(': ');
    }
  }
  return style;
}

const BROKEN = /pxpx|%%|NaN|undefined|\[object Object\]|No video set/;

const PHRASING_ONLY = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'a', 'button']);
const BLOCK_TAGS = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'p', 'section', 'ul']);

interface Dom {
  name?: string;
  children?: Dom[];
}

/** Elements that the HTML standard does not allow where they are */
function invalidNesting(html: string): string[] {
  const problems: string[] = [];
  const visit = (element: Dom, outer: string[]) => {
    const { name } = element;
    if (name) {
      const phrasing = outer.find((tag) => PHRASING_ONLY.has(tag));
      if (phrasing && BLOCK_TAGS.has(name)) problems.push(`<${name}> inside <${phrasing}>`);
      for (const tag of ['a', 'button']) {
        if ((name === 'a' || name === 'button') && outer.includes(tag)) problems.push(`<${name}> inside <${tag}>`);
      }
    }
    element.children?.forEach((child) => visit(child, name ? [...outer, name] : outer));
  };
  visit(parseDocument(html) as unknown as Dom, []);
  return problems;
}

describe('every block with its default settings', () => {
  it('has a style rule and a renderer', () => {
    expect(Object.keys(BLOCK_RULES).sort()).toEqual(Object.keys(DEFAULTS).sort());
  });

  it.each(Object.keys(DEFAULTS))('renders %s without broken values or invalid nesting', (type) => {
    const { html, css } = render(type);

    expect(html).not.toContain('unknown block');
    expect(html).not.toMatch(BROKEN);
    expect(css).not.toMatch(BROKEN);
    expect(invalidNesting(html)).toEqual([]);
  });
});

describe('values and names', () => {
  it('adds a unit only to bare numbers, and keeps zero', () => {
    const { css } = render('Container', { paddingTop: '40px', paddingLeft: 12, paddingRight: '5', paddingBottom: 0, margin: 0 });

    expect(styleOf(css)).toMatchObject({
      'padding-top': '40px', 'padding-left': '12px', 'padding-right': '5px', 'padding-bottom': '0px', 'margin-top': '0px',
    });
  });

  it('gives Spacer and Divider their sizes', () => {
    expect(styleOf(render('Spacer').css)).toMatchObject({ height: '40px' });
    expect(styleOf(render('Divider').css, '#pp-el > hr')).toMatchObject({ width: '100%', 'border-top-width': '1px' });
  });

  it('shows the video of source and url', () => {
    expect(render('Video').html).toContain('src="https://www.youtube.com/embed/dQw4w9WgXcQ"');
    expect(render('Video', { source: 'mp4', url: '/uploads/a.mp4' }).html).toContain('<video controls playsinline src="/uploads/a.mp4">');
    expect(render('Video', { source: 'vimeo', url: 'https://vimeo.com/123' }).html).toContain('https://player.vimeo.com/video/123');
  });

  it('renders the chosen icon, and no icon for an unknown name', () => {
    expect(render('Icon', { iconName: 'Heart', size: '32px' }).html).toMatch(/<svg[^>]*lucide-heart[^>]*width="32"/);
    expect(render('Icon', { iconName: 'constructor' }).html).not.toContain('<svg');
  });

  it('renders icon, title, description and layout of an Icon Box', () => {
    const { html, css } = render('IconBox', { text: 'Described', headingTag: 'h4', layout: 'left', gap: '4px' });

    expect(html).toMatch(/lucide-star/);
    expect(html).toContain('<h4 class="pp-iconbox-heading">Feature Title</h4>');
    expect(html).toContain('<p class="pp-iconbox-text">Described</p>');
    expect(styleOf(css)).toMatchObject({ 'flex-direction': 'row', gap: '4px' });
  });

  it('styles the variants of a Button and renders its icons', () => {
    expect(styleOf(render('Button').css)['background-color']).toBe('var(--pp-color-primary)');
    expect(styleOf(render('Button', { variant: 'outline' }).css).border).toBe('1px solid hsl(0 0% 89.8%)');

    const { html } = render('Button', { iconBefore: 'ArrowRight' });
    expect(html).toContain('lucide-arrow-right');
    expect(html).not.toContain('>ArrowRight');
  });

  it('applies the inner width and vertical alignment of a Section', () => {
    const { css } = render('Section', { maxWidth: '900px', verticalAlign: 'center' });

    expect(styleOf(css, '#pp-el > .pp-section-inner')).toMatchObject({
      'max-width': '900px', 'justify-content': 'center', 'padding-top': '40px',
    });
  });

  it('stacks Section, Container and Div as the builder does', () => {
    expect(styleOf(render('Container').css)['flex-direction']).toBe('column');
    expect(styleOf(render('Section').css, '#pp-el > .pp-section-inner')['flex-direction']).toBe('column');
    expect(styleOf(render('Div').css).display).toBeUndefined();
  });

  it('reads "h1" as level 1 and puts no paragraph into a heading', () => {
    const { html } = render('Heading', { level: 'h1', htmlContent: '<p style="text-align: center">One</p><p>Two</p>' });

    expect(html).toContain('<h1 id="pp-el"><span style="display: block; text-align: center">One<br>Two</span></h1>');
  });

  it('keeps the JavaScript of a Code Block', () => {
    expect(render('HTMLBlock', { javascript: 'window.a = 1;' }).html).toContain('<script>window.a = 1;</script>');
  });

  it('renders ROOT, without the height the empty canvas needs', () => {
    const tree = (props: Json) => renderContentJSON({ ROOT: node('Container', props, ['el']), el: node('Spacer', {}) });

    expect(tree({ padding: 24, minHeight: 400 }).html).toContain('<div id="pp-ROOT">');
    expect(styleOf(tree({ padding: 24, minHeight: 400 }).css, '#pp-ROOT')['min-height']).toBeUndefined();
    expect(styleOf(tree({ minHeight: 500 }).css, '#pp-ROOT')['min-height']).toBe('500px');
    expect(renderContentJSON({ ROOT: node('Container', {}) }).html).toBe('');
  });

  it('keeps the ROOT of header and page apart', () => {
    const content = { ROOT: node('Container', {}, ['el']), el: node('Spacer', {}) };

    expect(renderContentJSON(content, 'header').html).toContain('id="pp-ROOT-header"');
  });
});

describe('styles', () => {
  it('lets advanced styling win property by property', () => {
    const { css } = render('Heading', {
      color: '#ff0000', textAlign: 'center', advancedStyling: { typography: { fontSize: '50px' } },
    });

    expect(styleOf(css)).toMatchObject({
      'font-size': '50px', color: '#ff0000', 'text-align': 'center', 'font-weight': '700',
    });
  });

  it('lets zero padding and margin override the block', () => {
    const zero = { top: '0', right: '0', bottom: '0', left: '0', linked: true };
    const { css } = render('Section', { advancedStyling: { layout: { padding: zero, margin: zero } } });

    expect(styleOf(css)).toMatchObject({ 'padding-top': '0px', 'margin-left': '0px' });
    // The inner padding of the block is replaced, not added to
    expect(styleOf(css, '#pp-el > .pp-section-inner')['padding-top']).toBeUndefined();
  });

  it('lets none, normal, static and visible override a larger screen', () => {
    const { css } = render('Div', {
      breakpointStyling: {
        tablet: {
          layout: { position: { position: 'static' }, overflow: 'visible' },
          typography: { textTransform: 'none', fontStyle: 'normal' },
          border: { top: { width: 0, style: 'none', color: '#000' } },
          boxShadow: [],
        },
      },
    });
    const tablet = /@media \(max-width: 992px\) \{([\s\S]*)/.exec(css)![1];

    for (const declaration of ['position: static', 'overflow: visible', 'text-transform: none', 'font-style: normal', 'border-top: none', 'box-shadow: none']) {
      expect(tablet).toContain(`${declaration};`);
    }
  });
});

describe('ID, classes and attributes', () => {
  const metadata = {
    elementId: 'hero', appliedClasses: ['card'], customAttributes: [{ name: 'data-test', value: 'yes' }],
  };

  it('writes them, also from the old "elementMetadata"', () => {
    for (const props of [{ metadata }, { elementMetadata: metadata }]) {
      expect(render('Div', { ...props, className: 'wide' }).html).toContain('<div id="hero" class="wide card" data-test="yes">');
    }
  });

  it('keeps "metadata" where both have a value', () => {
    const { html } = render('Div', { metadata: { elementId: 'new' }, elementMetadata: metadata });

    expect(html).toContain('<div id="new" class="card" data-test="yes">');
  });
});

it('gives the page the reset of the builder canvas', () => {
  const page = buildFullPage({ title: 't', bodyHtml: '', css: '' });

  expect(page).toContain(':where(ol, ul, menu) { list-style: none; }');
  expect(page).toContain('.pp-wrap { display: inline-block; position: relative; }');
});
