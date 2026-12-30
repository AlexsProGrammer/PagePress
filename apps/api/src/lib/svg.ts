// PagePress v0.0.23 - 2026-12-30
// Rewrites an uploaded SVG from an allow list: no scripts, no event handlers,
// no foreignObject and nothing that loads from somewhere else

import { Parser } from 'htmlparser2';

const ALLOWED_ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'switch', 'view', 'a', 'title', 'desc', 'style', 'image',
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath', 'clipPath', 'mask', 'marker', 'pattern',
  'linearGradient', 'radialGradient', 'stop',
  'filter', 'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite', 'feConvolveMatrix',
  'feDiffuseLighting', 'feDisplacementMap', 'feDistantLight', 'feDropShadow', 'feFlood', 'feFuncA',
  'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feImage', 'feMerge', 'feMergeNode',
  'feMorphology', 'feOffset', 'fePointLight', 'feSpecularLighting', 'feSpotLight', 'feTile',
  'feTurbulence',
  'animate', 'animateMotion', 'animateTransform', 'mpath', 'set',
]);

const ANIMATIONS = new Set(['animate', 'animateTransform', 'set']);

const EMBEDDED_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,/i;

/** CSS or an attribute value that cannot load anything or run code */
function isSafeValue(value: string): boolean {
  // Backslashes are CSS escapes, which would hide the words checked below
  if (/\\|@import|javascript:|expression\s*\(|image-set\s*\(/i.test(value)) return false;
  // url() may only point into the file itself
  return !/url\s*\((?!\s*["']?#)/i.test(value);
}

function isSafeAttribute(element: string, name: string, value: string): boolean {
  if (!/^[a-zA-Z][a-zA-Z0-9_.:-]*$/.test(name)) return false;
  if (/^on/i.test(name) || /^xmlns/i.test(name)) return false;
  if (name === 'href' || name === 'xlink:href') {
    return value.startsWith('#') || (element === 'image' && EMBEDDED_IMAGE.test(value));
  }
  if (name.includes(':') && name !== 'xml:space' && name !== 'xlink:title') return false;
  return isSafeValue(value);
}

function escape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Returns the cleaned SVG, or null if there is no <svg> root
 */
export function sanitizeSvg(source: string): string | null {
  const output: string[] = [];
  const open: string[] = [];
  let skipped = 0;
  let hasRoot = false;
  let css: string | null = null;

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const isRoot = open.length === 0;
        // An animation must not be able to write a link or an event handler
        const animatesLink = ANIMATIONS.has(name) && /href|^on/i.test(attributes.attributeName ?? '');
        if (skipped > 0 || !ALLOWED_ELEMENTS.has(name) || animatesLink || (isRoot && (name !== 'svg' || hasRoot))) {
          skipped++;
          return;
        }

        const kept = Object.entries(attributes)
          .filter(([key, value]) => isSafeAttribute(name, key, value))
          .map(([key, value]) => ` ${key}="${escape(value)}"`);
        // Namespaces are set here, so the file cannot turn elements into HTML ones
        if (isRoot) {
          hasRoot = true;
          kept.unshift(' xmlns="http://www.w3.org/2000/svg"', ' xmlns:xlink="http://www.w3.org/1999/xlink"');
        }

        open.push(name);
        output.push(`<${name}${kept.join('')}>`);
        if (name === 'style') css = '';
      },
      ontext(text) {
        if (skipped > 0 || open.length === 0) return;
        if (css !== null) css += text;
        else output.push(escape(text));
      },
      onclosetag() {
        if (skipped > 0) {
          skipped--;
          return;
        }
        const name = open.pop();
        if (!name) return;
        if (name === 'style') {
          if (css !== null && isSafeValue(css)) output.push(escape(css));
          css = null;
        }
        output.push(`</${name}>`);
      },
    },
    { xmlMode: true, decodeEntities: true },
  );

  parser.write(source);
  parser.end();

  return hasRoot ? output.join('') : null;
}
