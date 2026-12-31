// Pictures in a grid or in columns of different heights, which can be opened large. It holds
// Image blocks, so every picture can be designed on its own

import { z } from 'zod';
import { defineBlock, type ViewProps } from '../define.js';
import { decls, flag, scalar } from '../values.js';

const count = (input: unknown, fallback: number) => String(Math.min(Math.max(Math.round(Number(input) || fallback), 1), 8));

function View({ props, attrs, children, overlay }: ViewProps) {
  return <div {...attrs} data-pp-gallery="" data-pp-large={props.large === false ? undefined : ''}>{overlay}{children}</div>;
}

const script = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-gallery][data-pp-large]'),function(root){
if(root.hasAttribute('data-pp-js')||!window.HTMLDialogElement)return;root.setAttribute('data-pp-js','');
var images=[].slice.call(root.querySelectorAll('img'));if(!images.length)return;
var dialog=document.createElement('dialog');dialog.className='pp-lightbox';dialog.setAttribute('aria-label','Picture');
function make(text,label,fn){var b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.addEventListener('click',fn);return b}
var big=document.createElement('img'),caption=document.createElement('p'),current=0;caption.setAttribute('aria-live','polite');
function show(i){current=(i+images.length)%images.length;var img=images[current];big.src=img.getAttribute('src');big.alt=img.alt;caption.textContent=(current+1)+' / '+images.length+(img.alt?': '+img.alt:'')}
var bar=document.createElement('div');
bar.appendChild(make('‹','Previous picture',function(){show(current-1)}));
bar.appendChild(make('›','Next picture',function(){show(current+1)}));
bar.appendChild(make('✕','Close',function(){dialog.close()}));
dialog.appendChild(bar);dialog.appendChild(big);dialog.appendChild(caption);root.appendChild(dialog);
dialog.addEventListener('keydown',function(e){if(e.key==='ArrowLeft')show(current-1);if(e.key==='ArrowRight')show(current+1)});
dialog.addEventListener('click',function(e){if(e.target===dialog)dialog.close()});
images.forEach(function(img,i){
var open=make('','Open picture'+(img.alt?': '+img.alt:''),function(){show(i);dialog.showModal()});
open.className='pp-gallery-open';open.setAttribute('aria-haspopup','dialog');
img.parentNode.insertBefore(open,img);open.appendChild(img);
dialog.addEventListener('close',function(){if(current===i)open.focus()})})})})();`;

export const Gallery = defineBlock({
  name: 'Gallery',
  version: 1,
  label: 'Gallery',
  icon: 'GalleryThumbnails',
  category: 'media',
  palette: {
    id: 'gallery', description: 'Pictures in a grid, with a large view',
    children: [{ block: 'Image' }, { block: 'Image' }, { block: 'Image' }],
  },
  defaults: { layout: 'grid', columns: 3, columnsMobile: 2, large: true, gap: 12, className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ layout: scalar, columns: scalar, columnsMobile: scalar, large: flag, gap: scalar, className: scalar }),
  controls: {
    layout: { type: 'select', label: 'Layout', fallback: 'grid', options: [{ value: 'grid', label: 'Grid' }, { value: 'masonry', label: 'Masonry' }] },
    columns: { type: 'number', label: 'Columns', fallback: 3, min: 1, max: 8, step: 1 },
    columnsMobile: { type: 'number', label: 'Columns on phones', fallback: 2, min: 1, max: 4, step: 1 },
    gap: { type: 'number', label: 'Gap', suffix: 'px', fallback: 12, min: 0, max: 48, step: 4 },
    large: { type: 'switch', label: 'Open large on click', fallback: true },
  },
  accepts: ['Image'],
  css: (props) => {
    const masonry = props.layout === 'masonry';
    const gap = `${Math.max(Number(props.gap ?? 12) || 0, 0)}px`;
    const columns = count(props.columns, 3);
    const mobile = count(props.columnsMobile, 2);
    const columnRule = (n: string): Record<string, string> => (masonry ? { 'column-count': n } : { 'grid-template-columns': `repeat(${n}, minmax(0, 1fr))` });
    return {
      root: decls(masonry
        ? { 'column-gap': gap, 'width': '100%', ...columnRule(columns) }
        : { 'display': 'grid', 'gap': gap, 'width': '100%', ...columnRule(columns) }),
      media: { mobile: { root: columnRule(mobile) } },
      parts: {
        ' > .pp-wrap': decls(masonry ? { 'break-inside': 'avoid', 'margin-bottom': gap } : { 'break-inside': undefined }),
        ' > .pp-wrap img': decls({ 'display': 'block', 'width': '100%', 'height': 'auto', 'aspect-ratio': masonry ? undefined : '4 / 3', 'object-fit': 'cover' }),
        ' .pp-gallery-open': { 'display': 'block', 'width': '100%', 'padding': '0', 'border': '0', 'background': 'none', 'cursor': 'zoom-in' },
        ' > .pp-lightbox': { 'max-width': '96vw', 'max-height': '94vh', 'padding': '8px', 'border': '0', 'background-color': '#000000', 'color': '#ffffff', 'text-align': 'center' },
        ' > .pp-lightbox::backdrop': { 'background-color': 'rgba(0,0,0,0.85)' },
        ' > .pp-lightbox > img': { 'max-width': '100%', 'max-height': '75vh', 'object-fit': 'contain' },
        ' > .pp-lightbox > div > button': { 'min-width': '44px', 'min-height': '44px', 'background': 'none', 'border': '0', 'color': '#ffffff', 'font-size': '24px', 'cursor': 'pointer' },
      },
    };
  },
  View,
  script: (props) => (props.large === false ? undefined : script),
});
