// An accordion of <details>, which works without JavaScript. The script only closes the others
// when one is opened

import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { decls, flag, scalar, textProp, value } from '../values.js';

const isEditing = (env: ViewProps['env']) => env.mode === 'builder' || !!env.canvas;

function View({ props, attrs, children, overlay }: ViewProps) {
  return (
    <div {...attrs} data-pp-accordion="" data-pp-single={props.single ? '' : undefined}>
      {overlay}
      {children}
    </div>
  );
}

const script = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-accordion][data-pp-single]'),function(root){
if(root.hasAttribute('data-pp-js'))return;root.setAttribute('data-pp-js','');
root.addEventListener('toggle',function(e){var t=e.target;if(!t.open||!t.matches('[data-pp-acc-item]')||t.closest('[data-pp-accordion]')!==root)return;
[].forEach.call(root.querySelectorAll('[data-pp-acc-item][open]'),function(d){if(d!==t&&d.closest('[data-pp-accordion]')===root)d.open=false})},true)})})();`;

export const Accordion = defineBlock({
  name: 'Accordion',
  version: 1,
  label: 'Accordion',
  icon: 'ListCollapse',
  category: 'advanced',
  palette: {
    id: 'accordion', description: 'Questions or sections that open and close',
    children: [
      { block: 'AccordionItem', props: { title: 'First question' }, children: [{ block: 'Text', props: { text: 'The answer to the first question.', htmlContent: '<p>The answer to the first question.</p>' } }] },
      { block: 'AccordionItem', props: { title: 'Second question' }, children: [{ block: 'Text', props: { text: 'The answer to the second question.', htmlContent: '<p>The answer to the second question.</p>' } }] },
    ],
  },
  defaults: { single: false, faq: false, className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ single: flag, faq: flag, className: scalar }),
  controls: {
    single: { type: 'switch', label: 'Only one open at a time', fallback: false },
    faq: { type: 'switch', label: 'These are frequently asked questions', fallback: false, hint: () => 'Tells search engines the questions and answers' },
  },
  accepts: ['AccordionItem'],
  css: () => ({ root: { 'display': 'flex', 'flex-direction': 'column', 'gap': '8px', 'width': '100%' } }),
  View,
  script: (props) => (props.single ? script : undefined),
});

function ItemView({ props, attrs, children, overlay, env }: ViewProps) {
  return (
    <details {...attrs} data-pp-acc-item="" open={isEditing(env) || props.open === true}>
      <summary>{textProp(props.title, 'Title')}</summary>
      {overlay}
      <div className="pp-acc-body">{children}</div>
    </details>
  );
}

export const AccordionItem = defineBlock({
  name: 'AccordionItem',
  version: 1,
  label: 'Accordion Item',
  icon: 'ChevronDownSquare',
  category: 'advanced',
  palette: { id: 'accordion-item', description: 'One section of an accordion' },
  defaults: { title: 'Title', open: false, titleColor: '', titleBackground: '', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ title: scalar, open: flag, titleColor: scalar, titleBackground: scalar, className: scalar }),
  controls: {
    title: { type: 'text', label: 'Title', dynamic: ['text'] },
    open: { type: 'switch', label: 'Open when the page loads', fallback: false },
    titleColor: { type: 'color', label: 'Title colour' },
    titleBackground: { type: 'color', label: 'Title background' },
  },
  accepts: true,
  css: (props) => ({
    root: { 'border': `1px solid ${colorRef('border')}`, 'border-radius': '6px' },
    parts: {
      ' > summary': decls({
        'padding': '12px 16px', 'cursor': 'pointer', 'font-weight': '600',
        'color': value(props.titleColor), 'background-color': value(props.titleBackground),
      }),
      ' > .pp-acc-body': { 'padding': '4px 16px 16px' },
    },
  }),
  View: ItemView,
});
