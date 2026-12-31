// A short explanation behind a button, with the Popover API. The button opens it without JavaScript;
// the script puts it next to the button and also opens it on hover and focus

import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { scalar, textProp } from '../values.js';

function View({ props, attrs, overlay, env }: ViewProps) {
  const editing = env.mode === 'builder' || !!env.canvas;
  const id = `${String(attrs.id)}-tip`;
  return (
    <span {...attrs} data-pp-tooltip="">
      {overlay}
      <button type="button" className="pp-tt-button" popoverTarget={id} aria-describedby={id}>{textProp(props.label, 'More information')}</button>
      <span id={id} className="pp-tt-text" role="tooltip" popover={editing ? undefined : 'auto'}>{textProp(props.text, 'Explanation')}</span>
    </span>
  );
}

const script = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-tooltip]'),function(root){
var button=root.querySelector(':scope>.pp-tt-button'),tip=root.querySelector(':scope>.pp-tt-text');
if(!button||!tip||!tip.showPopover||root.hasAttribute('data-pp-js'))return;root.setAttribute('data-pp-js','');
function place(){var r=button.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;
tip.style.margin='0';tip.style.left=Math.max(8,Math.min(r.left+r.width/2-w/2,document.documentElement.clientWidth-w-8))+'px';
tip.style.top=(r.top-h-8>8?r.top-h-8:r.bottom+8)+'px'}
function show(){try{tip.showPopover()}catch(e){}}
function hide(){try{tip.hidePopover()}catch(e){}}
tip.addEventListener('toggle',function(e){if(e.newState==='open')place()});
var wait;function later(){wait=setTimeout(function(){if(document.activeElement!==button)hide()},150)}
button.addEventListener('mouseenter',function(){clearTimeout(wait);show()});button.addEventListener('mouseleave',later);
tip.addEventListener('mouseenter',function(){clearTimeout(wait)});tip.addEventListener('mouseleave',later);
button.addEventListener('focus',show);button.addEventListener('blur',hide);
button.addEventListener('click',function(e){e.preventDefault();show()});
window.addEventListener('scroll',hide,{passive:true})})})();`;

export const Tooltip = defineBlock({
  name: 'Tooltip',
  version: 1,
  label: 'Tooltip',
  icon: 'MessageCircleQuestion',
  category: 'advanced',
  palette: { id: 'tooltip', description: 'A short explanation behind a button' },
  defaults: { label: 'More information', text: 'Explanation', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ label: scalar, text: scalar, className: scalar }),
  controls: {
    label: { type: 'text', label: 'Button text' },
    text: { type: 'text', label: 'Explanation', dynamic: ['text'] },
  },
  accepts: false,
  css: () => ({
    root: { 'display': 'inline-block' },
    parts: {
      ' > .pp-tt-button': { 'background': 'none', 'border': '0', 'border-bottom': '1px dashed currentColor', 'color': 'inherit', 'font': 'inherit', 'cursor': 'help', 'padding': '0' },
      ' > .pp-tt-text': { 'max-width': '18rem', 'padding': '8px 12px', 'border': '0', 'border-radius': '6px', 'font-size': '14px', 'background-color': colorRef('foreground'), 'color': colorRef('background') },
      ' > .pp-tt-text[popover]': { 'inset': 'auto' },
    },
  }),
  View,
  script,
});
