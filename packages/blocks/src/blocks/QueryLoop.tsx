import { z } from 'zod';
import { defineBlock } from '../define.js';
import { decls, length, scalar, value } from '../values.js';
import { DivView } from './containers.js';

/**
 * "Load more" and the filter forms without a page reload. Both are normal links and forms, so
 * that they work without this
 */
const SCRIPT = `(function(){if(window.ppLoops)return;window.ppLoops=1;
function get(url){return fetch(url,{credentials:'same-origin'}).then(function(r){return r.text()}).then(function(t){return new DOMParser().parseFromString(t,'text/html')})}
function loop(doc,el){return doc.querySelector('[data-pp-loop="'+el.getAttribute('data-pp-loop')+'"]')}
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a.pp-more');if(!a)return;var box=a.closest('[data-pp-loop]');if(!box)return;e.preventDefault();
get(a.href).then(function(doc){var next=loop(doc,box);if(!next){location.href=a.href;return}var nav=a.parentNode;
[].slice.call(next.children).forEach(function(c){if(c.className==='pp-loop-item')box.insertBefore(document.importNode(c,true),nav)});
var more=next.querySelector(':scope > .pp-pagination');if(more)nav.replaceWith(document.importNode(more,true));else nav.remove();
var s=doc.querySelector('style');if(s)document.head.appendChild(document.importNode(s,true))}).catch(function(){location.href=a.href})});
function apply(url){get(url).then(function(doc){[].forEach.call(document.querySelectorAll('[data-pp-loop]'),function(box){var next=loop(doc,box);if(next)box.replaceWith(document.importNode(next,true))});
var s=doc.querySelector('style');if(s)document.head.appendChild(document.importNode(s,true));history.pushState({},'',url)}).catch(function(){location.href=url})}
document.addEventListener('submit',function(e){var f=e.target;if(!f.classList||!f.classList.contains('pp-filter')||!document.querySelector('[data-pp-loop]'))return;e.preventDefault();
var q=new URLSearchParams();new FormData(f).forEach(function(v,k){if(v!=='')q.append(k,v)});var s=q.toString();apply(location.pathname+(s?'?'+s:''))});
document.addEventListener('change',function(e){var f=e.target.form;if(f&&f.classList.contains('pp-filter'))f.requestSubmit()});
addEventListener('popstate',function(){location.reload()})})();`;

export const QueryLoop = defineBlock({
  name: 'QueryLoop',
  version: 1,
  label: 'Query Loop',
  icon: 'Repeat',
  category: 'advanced',
  palette: { id: 'query-loop', description: 'Repeat a design for every entry' },
  defaults: {
    source: 'type', type: 'post', filters: [], terms: [], sameTerms: false, sortBy: 'createdAt', sortOrder: 'desc',
    limit: 12, skip: 0, excludeCurrent: false, pagination: 'none', filterable: false, columns: 1, gap: 24,
    className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined,
  },
  schema: z.object({ columns: scalar, gap: scalar, className: scalar }),
  controls: {
    columns: { type: 'number', label: 'Columns', group: 'Layout', min: 1, max: 6, step: 1, fallback: 1 },
    gap: { type: 'number', label: 'Gap', min: 0, max: 96, step: 4, suffix: 'px', fallback: 24 },
  },
  accepts: true,
  css: (props) => {
    const columns = Math.min(6, Math.max(1, Math.round(Number(props.columns)) || 1));
    const gap = length(props.gap ?? 24) ?? '24px';
    return {
      root: decls({
        'display': 'grid',
        'gap': value(gap),
        // Fewer columns by itself where there is no room for them
        'grid-template-columns': columns === 1
          ? 'minmax(0, 1fr)'
          : `repeat(auto-fill, minmax(min(100%, max(220px, calc((100% - ${columns - 1} * ${gap}) / ${columns}))), 1fr))`,
        'min-height': '30px',
      }),
      parts: {
        ' > :not(.pp-loop-item)': { 'grid-column': '1 / -1' },
        ' > .pp-loop-item': { 'min-width': '0' },
        ' > .pp-pagination': { 'display': 'flex', 'justify-content': 'center', 'gap': '12px' },
        ' > .pp-pagination [aria-current]': { 'font-weight': '700' },
      },
    };
  },
  script: SCRIPT,
  View: DivView,
});
