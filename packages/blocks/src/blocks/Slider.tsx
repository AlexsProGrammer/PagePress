// Slides side by side that snap while scrolling, so it works without JavaScript. The script adds
// arrows, dots and, only when asked for, automatic moving with a pause button

import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { decls, scalar, textProp } from '../values.js';

const seconds = (input: unknown) => Math.min(Math.max(Number(input) || 0, 0), 60);

function View({ props, attrs, children, overlay }: ViewProps) {
  const label = textProp(props.label, 'Slides') || 'Slides';
  return (
    <div {...attrs} data-pp-slider="" data-pp-interval={seconds(props.interval) || undefined}>
      {overlay}
      <div className="pp-sl-track" tabIndex={0} role="group" aria-roledescription="carousel" aria-label={label}>{children}</div>
    </div>
  );
}

const script = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-slider]'),function(root){
if(root.hasAttribute('data-pp-js'))return;
var track=root.querySelector(':scope>.pp-sl-track'),slides=[].slice.call(track.children);if(slides.length<2)return;
root.setAttribute('data-pp-js','');
var still=window.matchMedia('(prefers-reduced-motion: reduce)').matches,current=0;
var nav=document.createElement('div');nav.className='pp-sl-nav';
function make(text,label,fn){var b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.addEventListener('click',fn);nav.appendChild(b);return b}
function go(i){current=(i+slides.length)%slides.length;track.scrollTo({left:slides[current].offsetLeft-slides[0].offsetLeft,behavior:still?'auto':'smooth'});mark()}
function mark(){dots.forEach(function(d,i){if(i===current)d.setAttribute('aria-current','true');else d.removeAttribute('aria-current')})}
make('‹','Previous slide',function(){stop();go(current-1)});
var dots=slides.map(function(s,i){s.setAttribute('role','group');s.setAttribute('aria-roledescription','slide');s.setAttribute('aria-label',(i+1)+' of '+slides.length);
var d=make('','Show slide '+(i+1),function(){stop();go(i)});d.className='pp-sl-dot';return d});
make('›','Next slide',function(){stop();go(current+1)});
var timer=null,pause=null,every=Number(root.getAttribute('data-pp-interval'));
function stop(){if(!timer)return;clearInterval(timer);timer=null;if(pause){pause.textContent='Play';pause.setAttribute('aria-label','Start automatic moving')}}
function start(){timer=setInterval(function(){if(!root.matches(':hover')&&!root.contains(document.activeElement))go(current+1)},every*1000);pause.textContent='Pause';pause.setAttribute('aria-label','Pause automatic moving')}
if(every&&!still){pause=make('','Pause automatic moving',function(){if(timer)stop();else start()});start()}
var wait;track.addEventListener('scroll',function(){clearTimeout(wait);wait=setTimeout(function(){
var at=track.scrollLeft+slides[0].offsetLeft,best=0;slides.forEach(function(s,i){if(Math.abs(s.offsetLeft-at)<Math.abs(slides[best].offsetLeft-at))best=i});current=best;mark()},100)});
track.addEventListener('pointerdown',stop);
root.appendChild(nav);mark()})})();`;

export const Slider = defineBlock({
  name: 'Slider',
  version: 1,
  label: 'Slider',
  icon: 'GalleryHorizontal',
  category: 'advanced',
  palette: {
    id: 'slider', description: 'Slides next to each other',
    children: ['First', 'Second', 'Third'].map((name) => ({
      block: 'Container', props: { minHeight: 200, alignItems: 'center', justifyContent: 'center' },
      children: [{ block: 'Heading', props: { text: `${name} slide`, htmlContent: `${name} slide`, level: 3 } }],
    })),
  },
  defaults: { label: 'Slides', interval: 0, perView: 1, className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ label: scalar, interval: scalar, perView: scalar, className: scalar }),
  controls: {
    label: { type: 'text', label: 'Name', hint: () => 'Read out by screen readers' },
    perView: { type: 'number', label: 'Slides side by side (one on phones)', fallback: 1, min: 1, max: 4, step: 1 },
    interval: { type: 'number', label: 'Move on by itself after seconds (0: never)', fallback: 0, min: 0, max: 30, step: 1 },
  },
  accepts: true,
  css: (props) => {
    const per = Math.min(Math.max(Math.round(Number(props.perView) || 1), 1), 4);
    const basis = per === 1 ? '100%' : `calc((100% - ${(per - 1) * 16}px) / ${per})`;
    return {
      root: { 'width': '100%', 'position': 'relative' },
      parts: {
        ' > .pp-sl-track': { 'display': 'flex', 'gap': '16px', 'overflow-x': 'auto', 'scroll-snap-type': 'x mandatory', 'scrollbar-width': 'thin' },
        ' > .pp-sl-track > *': decls({ 'flex': `0 0 ${basis}`, 'min-width': '0', 'scroll-snap-align': 'start' }),
        ' > .pp-sl-nav': { 'display': 'flex', 'justify-content': 'center', 'align-items': 'center', 'flex-wrap': 'wrap', 'gap': '6px', 'margin-top': '8px' },
        ' > .pp-sl-nav > button': { 'min-width': '32px', 'min-height': '32px', 'border': `1px solid ${colorRef('border')}`, 'border-radius': '999px', 'background': 'none', 'color': 'inherit', 'cursor': 'pointer' },
        ' > .pp-sl-nav > button.pp-sl-dot': { 'min-width': '24px', 'min-height': '24px', 'width': '24px', 'border-width': '7px', 'border-color': 'transparent', 'background-color': colorRef('border'), 'background-clip': 'padding-box' },
        ' > .pp-sl-nav > button.pp-sl-dot[aria-current]': { 'background-color': colorRef('primary') },
      },
      media: { mobile: { parts: { ' > .pp-sl-track > *': { 'flex': '0 0 100%' } } } },
    };
  },
  View,
  script,
});
