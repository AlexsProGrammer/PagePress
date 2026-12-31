// A window over the page with <dialog>: opened by a button, after some time, or when the pointer
// leaves the window. Without JavaScript its content is shown in place

import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { flag, scalar, textProp } from '../values.js';

const TRIGGERS = ['button', 'time', 'exit'];

function View({ props, attrs, children, overlay, env }: ViewProps) {
  const editing = env.mode === 'builder' || !!env.canvas;
  const trigger = TRIGGERS.includes(String(props.trigger)) ? String(props.trigger) : 'button';
  const label = textProp(props.buttonLabel, 'Open') || 'Open';
  return (
    <div {...attrs} data-pp-modal="" data-pp-trigger={trigger}
      data-pp-delay={trigger === 'time' ? Math.max(Number(props.delay ?? 5) || 0, 0) : undefined}
      data-pp-remember={props.remember && trigger !== 'button' ? '' : undefined}>
      {overlay}
      {trigger === 'button' && <button type="button" className="pp-modal-open" hidden={!editing} aria-haspopup="dialog">{label}</button>}
      <dialog className="pp-modal-dialog" aria-label={textProp(props.title, 'Window') || 'Window'} open={editing}>
        <button type="button" className="pp-modal-close" hidden={!editing}><span aria-hidden="true">✕</span> Close</button>
        {children}
      </dialog>
    </div>
  );
}

const script = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-modal]'),function(root){
if(root.hasAttribute('data-pp-js'))return;
var dialog=root.querySelector(':scope>.pp-modal-dialog');if(!dialog||!dialog.showModal)return;
var close=dialog.querySelector(':scope>.pp-modal-close'),button=root.querySelector(':scope>.pp-modal-open');
var trigger=root.getAttribute('data-pp-trigger'),remember=root.hasAttribute('data-pp-remember'),key='pp-modal:'+root.id,shown=false,locked='';
root.setAttribute('data-pp-js','');close.hidden=false;
function dismissed(){try{return remember&&localStorage.getItem(key)==='1'}catch(e){return false}}
function open(){if(dialog.open)return;shown=true;locked=document.documentElement.style.overflow;document.documentElement.style.overflow='hidden';dialog.showModal()}
dialog.addEventListener('close',function(){document.documentElement.style.overflow=locked;if(remember){try{localStorage.setItem(key,'1')}catch(e){}}});
close.addEventListener('click',function(){dialog.close()});
dialog.addEventListener('click',function(e){if(e.target===dialog){var r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}});
if(button){button.hidden=false;button.addEventListener('click',open)}
else if(!dismissed()){
if(trigger==='time')setTimeout(function(){if(!shown&&!document.querySelector('dialog[open]:modal'))open()},Number(root.getAttribute('data-pp-delay'))*1000);
if(trigger==='exit')document.addEventListener('mouseout',function(e){if(!shown&&!e.relatedTarget&&e.clientY<=0)open()})}})})();`;

const control = { 'padding': '8px 16px', 'border-width': '1px', 'border-radius': '6px', 'cursor': 'pointer' };

export const Modal = defineBlock({
  name: 'Modal',
  version: 1,
  label: 'Modal',
  icon: 'AppWindow',
  category: 'advanced',
  palette: { id: 'modal', description: 'A window over the page' },
  defaults: {
    title: 'Window', trigger: 'button', buttonLabel: 'Open', delay: 5, remember: true,
    className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined,
  },
  schema: z.object({ title: scalar, trigger: scalar, buttonLabel: scalar, delay: scalar, remember: flag, className: scalar }),
  controls: {
    title: { type: 'text', label: 'Name of the window', hint: () => 'Read out by screen readers' },
    trigger: {
      type: 'select', label: 'Opens', fallback: 'button',
      options: [{ value: 'button', label: 'With a button' }, { value: 'time', label: 'After some time' }, { value: 'exit', label: 'When the visitor is leaving' }],
    },
    buttonLabel: { type: 'text', label: 'Button text', showIf: (p) => (p.trigger ?? 'button') === 'button' },
    delay: { type: 'number', label: 'Seconds', fallback: 5, min: 0, max: 120, step: 1, showIf: (p) => p.trigger === 'time' },
    remember: { type: 'switch', label: 'Do not show again once closed', fallback: true, showIf: (p) => p.trigger === 'time' || p.trigger === 'exit' },
  },
  accepts: true,
  css: () => ({
    root: {},
    parts: {
      ' > .pp-modal-open': control,
      ' > .pp-modal-dialog': {
        'max-width': 'min(40rem, 92vw)', 'width': '100%', 'max-height': '90vh', 'overflow-y': 'auto', 'padding': '20px', 'border': '0',
        'border-radius': '8px', 'background-color': colorRef('background'), 'color': colorRef('foreground'), 'box-shadow': '0 10px 50px rgba(0,0,0,0.3)',
      },
      ' > .pp-modal-dialog::backdrop': { 'background-color': 'rgba(0,0,0,0.55)' },
      ':not([data-pp-js]) > .pp-modal-dialog': {
        'display': 'block', 'position': 'static', 'max-width': '100%', 'max-height': 'none', 'box-shadow': 'none', 'padding': '0', 'margin': '0',
      },
      ' > .pp-modal-dialog > .pp-modal-close': { ...control, 'display': 'block', 'margin': '0 0 8px auto' },
    },
  }),
  View,
  script,
});
