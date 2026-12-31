// The consent banner. It writes the visitor's choice into a cookie, and the server adds the scripts
// of the chosen categories from then on. A technical base, not legal advice

import { z } from 'zod';
import { CONSENT_COOKIE, DEFAULT_SETTINGS, OPTIONAL_CONSENT } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { safeUrl } from '../safety.js';
import { decls, scalar } from '../values.js';

const LABELS: Record<typeof OPTIONAL_CONSENT[number], string> = { statistics: 'Statistics', marketing: 'Marketing' };

function View({ attrs, env, overlay }: ViewProps) {
  const texts = env.consent ?? DEFAULT_SETTINGS;
  const policy = safeUrl(texts.consentPolicyUrl);
  // In the editor the banner is always shown, so that it can be seen and styled
  const closed = env.mode === 'server' && !env.canvas;
  return (
    <div {...attrs}>
      {overlay}
      <button type="button" className="pp-consent-open" data-pp-consent-open="">{texts.consentSettingsLabel}</button>
      <div className="pp-consent-box" role="dialog" aria-label={texts.consentTitle} data-pp-consent="" hidden={closed}>
        <p className="pp-consent-title">{texts.consentTitle}</p>
        <p>
          {texts.consentText}
          {policy ? <> <a href={policy}>Privacy policy</a></> : null}
        </p>
        <div className="pp-consent-choices">
          <label><input type="checkbox" checked disabled readOnly /> Necessary</label>
          {OPTIONAL_CONSENT.map((category) => (
            <label key={category}><input type="checkbox" data-pp-category={category} /> {LABELS[category]}</label>
          ))}
        </div>
        <div className="pp-consent-actions">
          <button type="button" data-pp-choice="all">{texts.consentAcceptLabel}</button>
          <button type="button" data-pp-choice="none">{texts.consentRejectLabel}</button>
          <button type="button" data-pp-choice="selected">Save choice</button>
        </div>
      </div>
    </div>
  );
}

/** Runs once on a page that has the block. A link to #pp-consent opens the banner too */
const script = `(function(){
var NAME='${CONSENT_COOKIE}';
function read(){var m=document.cookie.match(new RegExp('(?:^|; )'+NAME+'=([^;]*)'));return m?m[1]:null}
var boxes=document.querySelectorAll('[data-pp-consent]');
function open(){var had=read()||'';boxes.forEach(function(box){box.querySelectorAll('[data-pp-category]').forEach(function(i){i.checked=had.split('.').indexOf(i.getAttribute('data-pp-category'))>=0});box.setAttribute('data-pp-live','');box.hidden=false})}
function save(list){var before=read(),value=list.join('.')||'none';
document.cookie=NAME+'='+value+'; path=/; max-age=15552000; samesite=lax'+(location.protocol==='https:'?'; secure':'');
boxes.forEach(function(box){box.hidden=true});
if(value!==(before||'none'))location.reload()}
document.addEventListener('click',function(e){var t=e.target;if(!t.closest)return;
if(t.closest('[data-pp-consent-open],a[href="#pp-consent"]')){e.preventDefault();open();return}
var button=t.closest('[data-pp-choice]');if(!button)return;
var box=button.closest('[data-pp-consent]'),choice=button.getAttribute('data-pp-choice');
var all=[].slice.call(box.querySelectorAll('[data-pp-category]'));
save(all.filter(function(i){return choice==='all'||(choice==='selected'&&i.checked)}).map(function(i){return i.getAttribute('data-pp-category')}))});
if(read()===null)open();
})();`;

const button = {
  'padding': '8px 16px',
  'border': '1px solid var(--pp-color-primary)',
  'border-radius': '6px',
  'cursor': 'pointer',
};

export const ConsentBanner = defineBlock({
  name: 'ConsentBanner',
  version: 1,
  label: 'Consent banner',
  icon: 'Cookie',
  category: 'advanced',
  palette: { id: 'consent-banner', description: 'Asks before scripts run' },
  defaults: { className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ className: scalar }),
  controls: {
    className: { type: 'text', label: 'Custom Classes' },
  },
  accepts: false,
  css: () => ({
    root: decls({ 'width': '100%' }),
    parts: {
      ' > .pp-consent-open': { 'cursor': 'pointer', 'font-size': '13px', 'text-decoration': 'underline', 'padding': '4px 0' },
      // It floats only on the public page. In the builder it stays where the block is
      ' > .pp-consent-box[data-pp-live]': { 'position': 'fixed', 'left': '16px', 'right': '16px', 'bottom': '16px', 'z-index': '2147483000' },
      ' > .pp-consent-box': {
        'max-width': '640px',
        'margin': '0 auto',
        'padding': '20px',
        'background-color': '#fff',
        'color': '#111',
        'border': '1px solid #ddd',
        'border-radius': '10px',
        'box-shadow': '0 10px 30px rgba(0,0,0,0.2)',
      },
      ' > .pp-consent-box > .pp-consent-title': { 'font-weight': '700', 'margin-bottom': '8px' },
      ' > .pp-consent-box a': { 'text-decoration': 'underline' },
      ' > .pp-consent-box > .pp-consent-choices': { 'display': 'flex', 'flex-wrap': 'wrap', 'gap': '16px', 'margin': '12px 0' },
      ' > .pp-consent-box > .pp-consent-actions': { 'display': 'flex', 'flex-wrap': 'wrap', 'gap': '8px' },
      ' > .pp-consent-box > .pp-consent-actions > button': button,
    },
  }),
  View,
  script,
});
