// Tabs. Without JavaScript every part is shown below its heading. The script makes tabs of them,
// and an accordion on phones

import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { scalar, textProp } from '../values.js';

function View({ attrs, children, overlay }: ViewProps) {
  return <div {...attrs} data-pp-tabs="">{overlay}{children}</div>;
}

const script = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-tabs]'),function(root){
if(root.hasAttribute('data-pp-js'))return;
var items=[].filter.call(root.children,function(c){return c.hasAttribute('data-pp-tab')});if(!items.length)return;
root.setAttribute('data-pp-js','');
var list=document.createElement('div');list.className='pp-tablist';list.setAttribute('role','tablist');
var mq=window.matchMedia('(max-width: 767px)'),current=0,open=[true];
var parts=items.map(function(item,i){
var title=item.querySelector(':scope>.pp-tab-title'),body=item.querySelector(':scope>.pp-tab-body');
var text=title.textContent,id=item.id+'-t';
var tab=document.createElement('button');tab.type='button';tab.textContent=text;tab.id=id+'ab';tab.setAttribute('role','tab');
body.id=id+'body';tab.setAttribute('aria-controls',body.id);list.appendChild(tab);
var head=document.createElement('button');head.type='button';head.textContent=text;head.id=id+'head';head.setAttribute('aria-controls',body.id);
tab.addEventListener('click',function(){current=i;show()});
head.addEventListener('click',function(){open[i]=!open[i];show()});
return{title:title,body:body,tab:tab,head:head,text:text}});
list.addEventListener('keydown',function(e){var n=parts.length,i=current;
if(e.key==='ArrowRight')i=(i+1)%n;else if(e.key==='ArrowLeft')i=(i+n-1)%n;else if(e.key==='Home')i=0;else if(e.key==='End')i=n-1;else return;
e.preventDefault();current=i;show();parts[i].tab.focus()});
root.insertBefore(list,items[0]);
function show(){var acc=mq.matches;root.setAttribute('data-pp-mode',acc?'accordion':'tabs');list.hidden=acc;
parts.forEach(function(p,i){
if(acc){p.title.textContent='';p.title.appendChild(p.head);
p.head.setAttribute('aria-expanded',String(!!open[i]));p.body.hidden=!open[i];
p.body.setAttribute('role','region');p.body.setAttribute('aria-labelledby',p.head.id);p.body.removeAttribute('tabindex');p.title.hidden=false}
else{p.title.textContent=p.text;p.title.hidden=true;
var on=i===current;p.tab.setAttribute('aria-selected',String(on));p.tab.tabIndex=on?0:-1;p.body.hidden=!on;
p.body.setAttribute('role','tabpanel');p.body.setAttribute('aria-labelledby',p.tab.id);p.body.tabIndex=0}})}
if(mq.addEventListener)mq.addEventListener('change',show);show()})})();`;

const tabItems = ['First tab', 'Second tab'].map((title) => ({
  block: 'TabItem', props: { title },
  children: [{ block: 'Text', props: { text: `What the ${title.toLowerCase()} holds.`, htmlContent: `<p>What the ${title.toLowerCase()} holds.</p>` } }],
}));

const button = { 'padding': '10px 16px', 'border': '0', 'background-color': 'transparent', 'color': 'inherit', 'font': 'inherit', 'cursor': 'pointer' };

export const Tabs = defineBlock({
  name: 'Tabs',
  version: 1,
  label: 'Tabs',
  icon: 'PanelTop',
  category: 'advanced',
  palette: { id: 'tabs', description: 'Parts behind tabs, an accordion on phones', children: tabItems },
  defaults: { className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ className: scalar }),
  controls: {},
  accepts: ['TabItem'],
  css: () => ({
    root: { 'width': '100%' },
    parts: {
      ' > .pp-tablist': { 'display': 'flex', 'flex-wrap': 'wrap', 'border-bottom': `1px solid ${colorRef('border')}` },
      ' > .pp-tablist[hidden]': { 'display': 'none' },
      ' > .pp-tablist > button': { ...button, 'border-bottom': '3px solid transparent' },
      ' > .pp-tablist > button[aria-selected="true"]': { 'border-bottom-color': colorRef('primary'), 'font-weight': '600' },
    },
  }),
  View,
  script,
});

function ItemView({ props, attrs, children, overlay }: ViewProps) {
  return (
    <div {...attrs} data-pp-tab="">
      <h3 className="pp-tab-title">{textProp(props.title, 'Tab')}</h3>
      {overlay}
      <div className="pp-tab-body">{children}</div>
    </div>
  );
}

export const TabItem = defineBlock({
  name: 'TabItem',
  version: 1,
  label: 'Tab',
  icon: 'SquareDashed',
  category: 'advanced',
  palette: { id: 'tab-item', description: 'One part of tabs' },
  defaults: { title: 'Tab', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ title: scalar, className: scalar }),
  controls: { title: { type: 'text', label: 'Title', dynamic: ['text'] } },
  accepts: true,
  css: () => ({
    root: { 'width': '100%' },
    parts: {
      ' > .pp-tab-title': { 'font-size': '1.1em', 'margin': '12px 0 8px' },
      ' > .pp-tab-title[hidden]': { 'display': 'none' },
      ' > .pp-tab-title > button': { ...button, 'width': '100%', 'text-align': 'left', 'border': `1px solid ${colorRef('border')}` },
      ' > .pp-tab-body': { 'padding': '12px 0' },
      ' > .pp-tab-body[hidden]': { 'display': 'none' },
    },
  }),
  View: ItemView,
});
