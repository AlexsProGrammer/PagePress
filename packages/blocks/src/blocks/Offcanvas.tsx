// A free area that slides in from the side, for example for filters or a shopping cart. Without
// JavaScript its content is shown in place

import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { OVERLAY_SCRIPT } from '../overlay.js';
import { scalar, textProp } from '../values.js';

function View({ props, attrs, children, overlay, env }: ViewProps) {
  // On the canvas the button is shown with the content below it, so that both can be styled
  const closed = env.mode === 'server' && !env.canvas;
  const label = textProp(props.buttonLabel, 'Open') || 'Open';
  const panel = `${String(attrs.id)}-panel`;
  return (
    <div {...attrs} data-pp-offcanvas="" data-pp-side={props.side === 'left' ? 'left' : 'right'}>
      {overlay}
      <button type="button" className="pp-oc-open" hidden={closed} aria-expanded="false" aria-controls={panel}>{label}</button>
      <div className="pp-oc-backdrop" data-pp-oc-close="" />
      <div className="pp-oc-panel" id={panel}>
        <button type="button" className="pp-oc-close" hidden data-pp-oc-close=""><span aria-hidden="true">✕</span> Close</button>
        {children}
      </div>
    </div>
  );
}

const script = `${OVERLAY_SCRIPT}
(function(){
[].forEach.call(document.querySelectorAll('[data-pp-offcanvas]'),function(root){
var open=root.querySelector(':scope>.pp-oc-open'),panel=root.querySelector(':scope>.pp-oc-panel');
if(!open||!panel||root.hasAttribute('data-pp-js'))return;
var close=panel.querySelector(':scope>.pp-oc-close');
var overlay=window.ppOverlay(panel,open.textContent.trim(),function(){root.removeAttribute('data-pp-open');open.setAttribute('aria-expanded','false')});
root.setAttribute('data-pp-js','');open.hidden=close.hidden=false;
open.addEventListener('click',function(){root.setAttribute('data-pp-open','');open.setAttribute('aria-expanded','true');overlay.open(open)});
root.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('[data-pp-oc-close]'))overlay.close()})});
})();`;

const control = { 'padding': '8px 16px', 'border-width': '1px', 'border-radius': '6px', 'cursor': 'pointer' };

export const Offcanvas = defineBlock({
  name: 'Offcanvas',
  version: 1,
  label: 'Offcanvas',
  icon: 'PanelRight',
  category: 'advanced',
  palette: { id: 'offcanvas', description: 'An area that slides in from the side' },
  defaults: { buttonLabel: 'Open', side: 'right', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ buttonLabel: scalar, side: scalar }),
  controls: {
    buttonLabel: { type: 'text', label: 'Button text' },
    side: { type: 'select', label: 'Slides in from', options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] },
  },
  accepts: true,
  css: () => ({
    root: {},
    parts: {
      ' > .pp-oc-open': control,
      ' > .pp-oc-panel > .pp-oc-close': { ...control, 'margin-bottom': '12px' },
      ' > .pp-oc-backdrop': { 'display': 'none' },
      '[data-pp-js] > .pp-oc-panel': { 'display': 'none' },
      '[data-pp-js][data-pp-open] > .pp-oc-panel': {
        'display': 'block', 'position': 'fixed', 'top': '0', 'bottom': '0', 'right': '0', 'width': 'min(24rem, 90vw)', 'z-index': '2147482000',
        'overflow-y': 'auto', 'padding': '20px', 'background-color': colorRef('background'), 'color': colorRef('foreground'),
        'box-shadow': '0 0 40px rgba(0,0,0,0.3)',
      },
      '[data-pp-js][data-pp-open][data-pp-side="left"] > .pp-oc-panel': { 'right': 'auto', 'left': '0' },
      '[data-pp-js][data-pp-open] > .pp-oc-backdrop': {
        'display': 'block', 'position': 'fixed', 'inset': '0', 'z-index': '2147481000', 'background-color': 'rgba(0,0,0,0.5)',
      },
    },
  }),
  View,
  script,
});
