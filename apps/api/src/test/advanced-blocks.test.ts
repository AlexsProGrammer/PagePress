// The advanced blocks as the server writes them: content without JavaScript, scripts only where
// they are needed, and nothing from other servers before the visitor asks

import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { allBlocks } from '@pagepress/blocks';
import { DEFAULT_THEME, parseCsv, stylingToCSS } from '@pagepress/types';
import { renderContent, renderContentJSON } from '../lib/renderer.js';
import { faqData } from '../lib/seo.js';

type Json = Record<string, unknown>;

const DEFAULTS: Record<string, Json> = JSON.parse(readFileSync(new URL('./fixtures/block-defaults.json', import.meta.url), 'utf8'));
const NEW = ['Grid', 'Accordion', 'AccordionItem', 'Tabs', 'TabItem', 'Modal', 'VideoPopup', 'Gallery', 'Slider', 'Tooltip', 'Alert', 'ProgressBar', 'Counter', 'Table', 'Map'];

const node = (type: string, props: Json, nodes: string[] = []): Json =>
  ({ type: { resolvedName: type }, props: { ...DEFAULTS[type], ...props }, nodes, linkedNodes: {} });

function page(children: Array<[string, string, Json, string[]?]>, top: string[]) {
  const tree: Json = { ROOT: node('Container', {}, top) };
  for (const [id, type, props, nodes] of children) tree[id] = node(type, props, nodes);
  return tree;
}

const one = (type: string, props: Json = {}) => renderContentJSON(page([['a', type, props]], ['a']), '', DEFAULT_THEME);

describe('every advanced block with its default settings', () => {
  it.each(NEW)('renders %s', (type) => {
    const { html, css } = one(type);
    expect(html).toContain('id="pp-a"');
    expect(html).not.toContain('data-pp-block-error');
    expect(html).not.toMatch(/undefined|NaN|\[object/);
    expect(css).not.toMatch(/undefined|NaN|\[object/);
    expect(html).not.toContain('<iframe');
  });

  it('keeps every script small and valid', () => {
    for (const block of allBlocks().filter((b) => NEW.includes(b.name) || b.name === 'Container')) {
      const script = typeof block.script === 'function'
        ? block.script({ single: true, dismissible: true, backgroundVideo: '/uploads/a.mp4' })
        : block.script;
      if (!script) continue;
      expect(script.length, block.name).toBeLessThan(5 * 1024);
      expect(() => new Function(script), block.name).not.toThrow();
    }
  });

  it('adds no script to a page without them', () => {
    expect(one('Container').scripts).toEqual([]);
    expect(one('Section').scripts).toEqual([]);
    expect(one('Heading').scripts).toEqual([]);
    expect(one('Accordion').scripts).toEqual([]);
    expect(one('Alert').scripts).toEqual([]);
    expect(one('Accordion', { single: true }).scripts).toHaveLength(1);
    expect(one('Alert', { dismissible: true }).scripts).toHaveLength(1);
  });
});

describe('content and privacy', () => {
  it('writes accordion questions for search engines only when asked', () => {
    const tree = (faq: boolean) => page([
      ['acc', 'Accordion', { faq }, ['item']],
      ['item', 'AccordionItem', { title: 'Is <it> free?' }, ['text']],
      ['text', 'Text', { htmlContent: '<p>Yes &amp; <strong>always</strong></p>' }],
    ], ['acc']);
    const { html, faq } = renderContentJSON(tree(true), '', DEFAULT_THEME);
    expect(html).toContain('<summary>Is &lt;it&gt; free?</summary>');
    expect(faq).toEqual([{ question: 'Is <it> free?', answer: 'Yes & always' }]);
    expect(renderContentJSON(tree(false), '', DEFAULT_THEME).faq).toEqual([]);
    expect(faqData(faq)[0]).toMatchObject({ '@type': 'FAQPage' });
    expect(faqData([])).toEqual([]);
  });

  it('asks YouTube for nothing before the click, and shows no preview picture of others', () => {
    const { html } = one('VideoPopup', { url: 'https://youtu.be/dQw4w9WgXcQ', posterImage: 'https://evil.example/x.png' });
    expect(html).toContain('data-pp-embed="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"');
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('<iframe');
    expect(one('VideoPopup', { posterImage: '//evil.example/x.png' }).html).not.toContain('evil.example');
    expect(one('VideoPopup', { url: 'javascript:alert(1)', source: 'mp4' }).html).not.toContain('javascript:');
  });

  it('loads a map only on request and keeps its numbers in range', () => {
    const { html } = one('Map', { latitude: '"><script>', longitude: 999 });
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('<script');
    expect(html).toContain('marker=48.2082%2C180');
  });

  it('escapes cells and texts', () => {
    const { html } = one('Table', { rows: [['<b>x</b>'], ['<img src=x onerror=alert(1)>']], caption: '<i>c</i>' });
    expect(html).toContain('<th scope="col">&lt;b&gt;x&lt;/b&gt;</th>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<i>');
  });

  it('writes the grid per screen and lets no value leave its rule', () => {
    const { css } = one('Grid', { gridColumns: '1fr}body{display:none', gridAreas: 'a a\nb"; } x', gridColumnsMobile: '1' });
    expect(css).not.toContain('}body');
    expect(css).toContain('grid-template-areas: "a a" "b  x"');
    expect(css).toMatch(/@media \(max-width: \d+px\) \{\n#pp-a \{\n {2}grid-template-columns: repeat\(1,/);
    expect(one('Container', { display: 'grid', gridColumns: '4' }).css).toContain('repeat(4, minmax(0, 1fr))');
  });

  it('puts a video and an overlay behind a container', async () => {
    const tree = page([['a', 'Section', { backgroundVideo: '/uploads/a.mp4', overlayColor: '#000000' }]], ['a']);
    const { html, css, scripts } = await renderContent(tree);
    expect(html).toContain('class="pp-bg-video"');
    expect(html).not.toContain('autoplay');
    expect(css).toContain('.pp-bg-overlay');
    expect(scripts).toHaveLength(1);
  });

  it('animates only known kinds, with one script for all', () => {
    const tree = page([
      ['a', 'Heading', { animation: { type: 'fade', delay: 99999 } }],
      ['b', 'Heading', { animation: { type: 'zoom' } }],
      ['c', 'Heading', { animation: { type: '"><script>' } }],
    ], ['a', 'b', 'c']);
    const { html, scripts, css } = renderContentJSON(tree, '', DEFAULT_THEME);
    expect(html).toContain('data-pp-animate="fade" data-pp-delay="5000"');
    expect(html.match(/data-pp-animate/g)).toHaveLength(2);
    expect(scripts).toHaveLength(1);
    expect(css.match(/@keyframes pp-fade/g)).toHaveLength(1);
  });

  it('writes blend modes, clip path and aspect ratio', () => {
    expect(stylingToCSS({ effects: { mixBlendMode: 'multiply', clipPath: 'circle(50%)}x{', aspectRatio: '1 / 1' } }))
      .toEqual({ 'mix-blend-mode': 'multiply', 'clip-path': 'circle(50%)x', 'aspect-ratio': '1 / 1' });
  });
});

describe('CSV', () => {
  it('reads quotes, separators and uneven rows', () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\nz\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['z', '']]);
    expect(parseCsv('\uFEFFa;b\r\n1,5;2')).toEqual([['a', 'b'], ['1,5', '2']]);
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv(Array(500).fill('a').join('\n'))).toHaveLength(200);
  });
});
