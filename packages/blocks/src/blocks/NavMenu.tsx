// A menu of the site. Without JavaScript every level is shown as a nested list. With it, submenus open
// on hover or click, and on narrow screens a button opens the menu as a panel. It follows the pattern
// for site navigation: links and buttons with aria-expanded, no role="menu"

import { z } from 'zod';
import { colorRef, type ResolvedMenuItem } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { OVERLAY_SCRIPT } from '../overlay.js';
import { safeUrl } from '../safety.js';
import { scalar, textProp } from '../values.js';

/** What the server resolved for the chosen menu */
export interface MenuData {
  items: ResolvedMenuItem[];
  /** Screens up to this width get the menu button. 0: never */
  mobileWidth: number;
  widths: { tablet: number; mobile: number };
}

const classes = (...names: Array<string | false | undefined>) => names.filter(Boolean).join(' ') || undefined;

function Items({ items, id }: { items: ResolvedMenuItem[]; id: string }) {
  return items.map((item, index) => {
    const children = item.children ?? [];
    const key = `${id}-${index}`;
    const url = item.url === null ? '' : safeUrl(item.url);
    return (
      <li
        key={key}
        className={classes(
          item.current && 'pp-current',
          item.currentParent && 'pp-current-parent',
          ...(item.hiddenOn ?? []).map((device) => `pp-hide-${device}`),
          item.cssClass,
        )}
      >
        <div className="pp-nav-row">
          {url ? (
            <a
              href={url}
              aria-current={item.current ? 'page' : undefined}
              {...(item.newTab && { target: '_blank', rel: 'noopener noreferrer' })}
            >
              {item.label}
            </a>
          ) : <span className="pp-nav-heading">{item.label}</span>}
          {children.length > 0 && (
            <button type="button" className="pp-nav-sub" hidden aria-expanded="false" aria-controls={key} aria-label={`Submenu of ${item.label}`}>
              <span aria-hidden="true">▾</span>
            </button>
          )}
        </div>
        {children.length > 0 && <ul id={key}><Items items={children} id={key} /></ul>}
      </li>
    );
  });
}

/** Conditions on the device are settled by the browser, as the server cannot know the screen */
function deviceCss(id: string, { tablet, mobile }: MenuData['widths']): string {
  return [
    `@media (min-width: ${tablet + 1}px) { #${id} .pp-hide-desktop { display: none !important; } }`,
    `@media (min-width: ${mobile + 1}px) and (max-width: ${tablet}px) { #${id} .pp-hide-tablet { display: none !important; } }`,
    `@media (max-width: ${mobile}px) { #${id} .pp-hide-mobile { display: none !important; } }`,
  ].join('\n');
}

const usesDevices = (items: ResolvedMenuItem[]): boolean =>
  items.some((item) => !!item.hiddenOn?.length || usesDevices(item.children ?? []));

function View({ props, attrs, overlay, placeholder, data }: ViewProps & { data?: unknown }) {
  const menu = data as MenuData | undefined;
  const items = menu?.items ?? [];
  const id = String(attrs.id);
  const panel = `${id}-panel`;
  const toggle = textProp(props.toggleLabel, 'Menu') || 'Menu';
  return (
    <div
      {...attrs}
      data-pp-nav=""
      data-pp-direction={props.orientation === 'vertical' ? 'vertical' : 'horizontal'}
      data-pp-submenu={props.submenu === 'click' ? 'click' : 'hover'}
      data-pp-mobile-width={menu?.mobileWidth || undefined}
      data-pp-style={props.mobileStyle === 'full' ? 'full' : 'slide'}
    >
      {overlay}
      {items.length === 0 ? placeholder : (
        <nav aria-label={textProp(props.menuLabel, 'Main') || 'Main'}>
          <button type="button" className="pp-nav-toggle" hidden aria-expanded="false" aria-controls={panel}>
            <span aria-hidden="true">☰</span> {toggle}
          </button>
          <div className="pp-nav-backdrop" data-pp-nav-close="" />
          <div className="pp-nav-panel" id={panel}>
            <button type="button" className="pp-nav-close" hidden data-pp-nav-close="">
              <span aria-hidden="true">✕</span> Close
            </button>
            <ul className="pp-nav-list"><Items items={items} id={`${id}-sub`} /></ul>
          </div>
          {menu && usesDevices(items) && <style>{deviceCss(id, menu.widths)}</style>}
        </nav>
      )}
    </div>
  );
}

const script = `${OVERLAY_SCRIPT}
(function(){
[].forEach.call(document.querySelectorAll('[data-pp-nav]'),function(root){
var toggle=root.querySelector('.pp-nav-toggle'),panel=root.querySelector('.pp-nav-panel');
if(!toggle||!panel||root.hasAttribute('data-pp-js'))return;
var closer=root.querySelector('.pp-nav-close'),hover=root.getAttribute('data-pp-submenu')==='hover';
var overlay=window.ppOverlay(panel,toggle.textContent.replace('\\u2630','').trim(),function(){root.removeAttribute('data-pp-open');toggle.setAttribute('aria-expanded','false')});
function mobile(){return root.hasAttribute('data-pp-mobile')}
function button(li){return li.querySelector(':scope>.pp-nav-row>.pp-nav-sub')}
function set(li,open){if(open)li.setAttribute('data-pp-expanded','');else{li.removeAttribute('data-pp-expanded');li.removeAttribute('data-pp-hovered')}button(li).setAttribute('aria-expanded',String(open))}
function closeAll(keep){[].forEach.call(root.querySelectorAll('li[data-pp-expanded]'),function(li){if(!keep||!li.contains(keep))set(li,false)})}
root.setAttribute('data-pp-js','');
[].forEach.call(root.querySelectorAll('.pp-nav-sub'),function(sub){
var li=sub.parentNode.parentNode;sub.hidden=false;
sub.addEventListener('click',function(){var open=!li.hasAttribute('data-pp-expanded')||li.hasAttribute('data-pp-hovered');li.removeAttribute('data-pp-hovered');if(!mobile())closeAll(li);set(li,open)});
li.addEventListener('pointerenter',function(e){if(hover&&!mobile()&&e.pointerType==='mouse'&&!li.hasAttribute('data-pp-expanded')){closeAll(li);set(li,true);li.setAttribute('data-pp-hovered','')}});
li.addEventListener('pointerleave',function(e){if(hover&&!mobile()&&e.pointerType==='mouse')set(li,false)});
li.addEventListener('focusout',function(e){if(!mobile()&&e.relatedTarget&&!li.contains(e.relatedTarget))set(li,false)});
li.addEventListener('keydown',function(e){if(e.key==='Escape'&&li.hasAttribute('data-pp-expanded')){e.preventDefault();e.stopPropagation();set(li,false);sub.focus()}})});
document.addEventListener('click',function(e){if(!mobile()&&!root.contains(e.target))closeAll()});
toggle.addEventListener('click',function(){root.setAttribute('data-pp-open','');toggle.setAttribute('aria-expanded','true');overlay.open(toggle)});
root.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('[data-pp-nav-close],.pp-nav-panel a[href]'))overlay.close()});
var width=Number(root.getAttribute('data-pp-mobile-width'));
if(!width)return;
var query=matchMedia('(max-width: '+width+'px)');
function apply(){overlay.close();closeAll();
if(query.matches)root.setAttribute('data-pp-mobile','');else root.removeAttribute('data-pp-mobile');
toggle.hidden=closer.hidden=!query.matches}
query.addEventListener('change',apply);apply()});
})();`;

const control = {
  'padding': '6px 12px',
  'border-width': '1px',
  'border-radius': '6px',
  'cursor': 'pointer',
};

export const NavMenu = defineBlock({
  name: 'NavMenu',
  version: 1,
  label: 'Nav Menu',
  icon: 'Menu',
  category: 'advanced',
  palette: { id: 'nav-menu', description: 'A menu of the site, with submenus and a mobile button' },
  defaults: {
    menu: '', orientation: 'horizontal', submenu: 'hover', mobileFrom: 'mobile', mobileStyle: 'slide', menuLabel: 'Main', toggleLabel: 'Menu',
    className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined,
  },
  schema: z.object({
    menu: scalar, orientation: scalar, submenu: scalar, mobileFrom: scalar, mobileStyle: scalar, menuLabel: scalar, toggleLabel: scalar,
  }),
  controls: {
    orientation: { type: 'select', label: 'Direction', options: [{ value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }] },
    submenu: { type: 'select', label: 'Submenus open on', options: [{ value: 'hover', label: 'Hover' }, { value: 'click', label: 'Click' }] },
    mobileFrom: {
      type: 'select', label: 'Menu button on', options: [
        { value: 'tablet', label: 'Tablet and smaller' }, { value: 'mobile', label: 'Mobile and smaller' },
        { value: 'portrait', label: 'Mobile portrait' }, { value: 'never', label: 'Never' },
      ],
    },
    mobileStyle: { type: 'select', label: 'Mobile menu', options: [{ value: 'slide', label: 'Slides in' }, { value: 'full', label: 'Full screen' }] },
    menuLabel: { type: 'text', label: 'Name for screen readers' },
    toggleLabel: { type: 'text', label: 'Menu button text' },
  },
  accepts: false,
  css: () => ({
    root: {},
    parts: {
      ' ul': { 'list-style': 'none', 'margin': '0', 'padding': '0' },
      ' .pp-nav-list': { 'display': 'flex', 'flex-wrap': 'wrap', 'gap': '4px 24px' },
      '[data-pp-direction="vertical"] .pp-nav-list': { 'flex-direction': 'column' },
      ' li': { 'position': 'relative' },
      ' li ul': { 'padding-inline-start': '16px' },
      ' .pp-nav-row': { 'display': 'flex', 'align-items': 'center', 'gap': '2px' },
      ' .pp-nav-row > a, .pp-nav-row > span': { 'display': 'inline-block', 'padding': '6px 0', 'color': 'inherit' },
      ' .pp-current > .pp-nav-row > a': { 'font-weight': '700', 'text-decoration': 'underline' },
      ' .pp-current-parent > .pp-nav-row > a, .pp-current-parent > .pp-nav-row > span': { 'font-weight': '700' },
      ' .pp-nav-sub': { 'padding': '4px 8px', 'cursor': 'pointer' },
      ' .pp-nav-toggle, .pp-nav-close': control,
      ' .pp-nav-backdrop': { 'display': 'none' },
      // Wide screens: submenus are closed until they are asked for
      '[data-pp-js]:not([data-pp-mobile]) li > ul': { 'display': 'none' },
      '[data-pp-js]:not([data-pp-mobile]) li[data-pp-expanded] > ul': { 'display': 'block' },
      '[data-pp-js][data-pp-direction="horizontal"]:not([data-pp-mobile]) li > ul': {
        'position': 'absolute', 'left': '0', 'top': '100%', 'z-index': '1000', 'min-width': '12rem', 'padding': '6px 12px',
        'background-color': colorRef('background'), 'border': '1px solid rgba(0,0,0,0.12)', 'border-radius': '8px',
        'box-shadow': '0 10px 30px rgba(0,0,0,0.12)',
      },
      '[data-pp-js][data-pp-direction="horizontal"]:not([data-pp-mobile]) li li > ul': { 'left': '100%', 'top': '0' },
      // Narrow screens: the panel
      '[data-pp-mobile] .pp-nav-panel': { 'display': 'none' },
      '[data-pp-mobile][data-pp-open] .pp-nav-panel': {
        'display': 'block', 'position': 'fixed', 'top': '0', 'bottom': '0', 'right': '0', 'width': 'min(20rem, 85vw)', 'z-index': '2147482000',
        'overflow-y': 'auto', 'padding': '20px', 'background-color': colorRef('background'), 'color': colorRef('foreground'),
        'box-shadow': '0 0 40px rgba(0,0,0,0.3)',
      },
      '[data-pp-mobile][data-pp-open][data-pp-style="full"] .pp-nav-panel': { 'left': '0', 'width': 'auto' },
      '[data-pp-mobile][data-pp-open] .pp-nav-backdrop': {
        'display': 'block', 'position': 'fixed', 'inset': '0', 'z-index': '2147481000', 'background-color': 'rgba(0,0,0,0.5)',
      },
      '[data-pp-mobile] .pp-nav-close': { 'margin-bottom': '12px' },
      '[data-pp-mobile] .pp-nav-list': { 'flex-direction': 'column' },
      '[data-pp-mobile] li > ul': { 'display': 'none' },
      '[data-pp-mobile] li[data-pp-expanded] > ul': { 'display': 'block' },
    },
  }),
  load: async (props, ctx) => ctx.source?.('menu', props),
  View,
  script,
});
