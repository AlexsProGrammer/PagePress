// Alert, Progress Bar and Counter. All of them say what they show without JavaScript

import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { decls, flag, scalar, textProp, value } from '../values.js';

const KINDS: Record<string, { color: string; label: string }> = {
  info: { color: '#2563eb', label: 'Information' },
  success: { color: '#15803d', label: 'Success' },
  warning: { color: '#a16207', label: 'Warning' },
  danger: { color: '#b91c1c', label: 'Important' },
};

const kindOf = (input: unknown) => (Object.hasOwn(KINDS, String(input)) ? KINDS[String(input)]! : KINDS.info!);

function AlertView({ props, attrs, overlay, env }: ViewProps) {
  const title = textProp(props.title, '');
  return (
    <div {...attrs} data-pp-alert="" role="note" aria-label={title || kindOf(props.kind).label}>
      {overlay}
      <div className="pp-alert-body">
        {title && <strong>{title}</strong>}
        <p>{textProp(props.text, 'Something worth knowing.')}</p>
      </div>
      {!!props.dismissible && <button type="button" className="pp-alert-close" hidden={env.mode !== 'builder' && !env.canvas} aria-label="Close this message">✕</button>}
    </div>
  );
}

const alertScript = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-alert]>.pp-alert-close'),function(b){
if(!b.hidden)return;b.hidden=false;b.addEventListener('click',function(){b.parentNode.remove()})})})();`;

const look = { className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined };

export const Alert = defineBlock({
  name: 'Alert',
  version: 1,
  label: 'Alert',
  icon: 'Info',
  category: 'basic',
  palette: { id: 'alert', description: 'A highlighted message' },
  defaults: { kind: 'info', title: '', text: 'Something worth knowing.', dismissible: false, ...look },
  schema: z.object({ kind: scalar, title: scalar, text: scalar, dismissible: flag, className: scalar }),
  controls: {
    kind: { type: 'select', label: 'Kind', fallback: 'info', options: Object.entries(KINDS).map(([v, k]) => ({ value: v, label: k.label })) },
    title: { type: 'text', label: 'Title', dynamic: ['text'] },
    text: { type: 'text', label: 'Text', dynamic: ['text'] },
    dismissible: { type: 'switch', label: 'Visitors can close it', fallback: false },
  },
  accepts: false,
  css: (props) => ({
    root: { 'display': 'flex', 'gap': '12px', 'align-items': 'flex-start', 'width': '100%', 'padding': '12px 16px', 'border': `1px solid ${kindOf(props.kind).color}`, 'border-left-width': '6px', 'border-radius': '6px' },
    parts: {
      ' > .pp-alert-body': { 'flex': '1' },
      ' > .pp-alert-body > p': { 'margin': '0' },
      ' > .pp-alert-close': { 'background': 'none', 'border': '0', 'color': 'inherit', 'cursor': 'pointer', 'min-width': '24px', 'min-height': '24px' },
      ' > .pp-alert-close[hidden]': { 'display': 'none' },
    },
  }),
  View: AlertView,
  script: (props) => (props.dismissible ? alertScript : undefined),
});

const percent = (input: unknown) => Math.min(Math.max(Number(input ?? 60) || 0, 0), 100);

function ProgressView({ props, attrs, overlay }: ViewProps) {
  const label = textProp(props.label, 'Progress');
  const done = percent(props.value);
  return (
    <div {...attrs}>
      {overlay}
      <div className="pp-progress-label"><span>{label}</span><span>{done}%</span></div>
      <div className="pp-progress-track" role="progressbar" aria-label={label || 'Progress'} aria-valuenow={done} aria-valuemin={0} aria-valuemax={100}>
        <div className="pp-progress-bar" />
      </div>
    </div>
  );
}

export const ProgressBar = defineBlock({
  name: 'ProgressBar',
  version: 1,
  label: 'Progress Bar',
  icon: 'ChartBar',
  category: 'basic',
  palette: { id: 'progress', description: 'How far something is' },
  defaults: { label: 'Progress', value: 60, barColor: '', ...look },
  schema: z.object({ label: scalar, value: scalar, barColor: scalar, className: scalar }),
  controls: {
    label: { type: 'text', label: 'Label', dynamic: ['text'] },
    value: { type: 'number', label: 'Value', suffix: '%', fallback: 60, min: 0, max: 100, step: 1 },
    barColor: { type: 'color', label: 'Bar colour' },
  },
  accepts: false,
  css: (props) => ({
    root: { 'width': '100%' },
    parts: {
      ' > .pp-progress-label': { 'display': 'flex', 'justify-content': 'space-between', 'gap': '12px', 'margin-bottom': '4px' },
      ' > .pp-progress-track': { 'height': '10px', 'border-radius': '999px', 'background-color': colorRef('border'), 'overflow': 'hidden' },
      ' > .pp-progress-track > .pp-progress-bar': decls({ 'height': '100%', 'width': `${percent(props.value)}%`, 'background-color': value(props.barColor) ?? colorRef('primary') }),
    },
  }),
  View: ProgressView,
});

function CounterView({ props, attrs, overlay }: ViewProps) {
  const end = Number(props.value ?? 100) || 0;
  return (
    <div {...attrs} data-pp-counter="">
      {overlay}
      <div className="pp-counter-number">
        {textProp(props.prefix, '')}<span className="pp-counter-value" data-pp-end={end}>{end}</span>{textProp(props.suffix, '')}
      </div>
      <div className="pp-counter-label">{textProp(props.label, 'Label')}</div>
    </div>
  );
}

// The number in the page is the final one. Screen readers get it, the moving one is hidden from them
const counterScript = `(function(){
if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||!window.IntersectionObserver)return;
[].forEach.call(document.querySelectorAll('[data-pp-counter] .pp-counter-value'),function(el){
if(el.hasAttribute('data-pp-js'))return;el.setAttribute('data-pp-js','');
var end=Number(el.getAttribute('data-pp-end')),digits=(String(end).split('.')[1]||'').length;
var o=new IntersectionObserver(function(entries){if(!entries[0].isIntersecting)return;o.disconnect();
var real=el.cloneNode(true);real.removeAttribute('class');real.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
el.parentNode.insertBefore(real,el);el.setAttribute('aria-hidden','true');
var start=null;requestAnimationFrame(function step(t){if(start===null)start=t;var p=Math.min((t-start)/1200,1);
el.textContent=(end*(1-Math.pow(1-p,3))).toFixed(digits);if(p<1)requestAnimationFrame(step);else{el.textContent=String(end);el.removeAttribute('aria-hidden');real.remove()}})},{threshold:.5});
o.observe(el)})})();`;

export const Counter = defineBlock({
  name: 'Counter',
  version: 1,
  label: 'Counter',
  icon: 'Hash',
  category: 'basic',
  palette: { id: 'counter', description: 'A number that counts up' },
  defaults: { value: 100, prefix: '', suffix: '', label: 'Label', ...look },
  schema: z.object({ value: scalar, prefix: scalar, suffix: scalar, label: scalar, className: scalar }),
  controls: {
    value: { type: 'text', label: 'Number', dynamic: ['text'] },
    prefix: { type: 'text', label: 'Before the number' },
    suffix: { type: 'text', label: 'After the number' },
    label: { type: 'text', label: 'Label', dynamic: ['text'] },
  },
  accepts: false,
  css: () => ({
    root: { 'text-align': 'center', 'position': 'relative' },
    parts: { ' > .pp-counter-number': { 'font-size': '2.5em', 'font-weight': '700', 'line-height': '1.2' } },
  }),
  View: CounterView,
  script: counterScript,
});
