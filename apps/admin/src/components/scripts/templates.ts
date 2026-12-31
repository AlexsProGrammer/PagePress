// Starting points for new scripts

import { scriptInputSchema, type ScriptInput } from '@pagepress/types';
import { t } from '@/i18n';

const make = (values: Partial<ScriptInput> & Pick<ScriptInput, 'name' | 'type'>): ScriptInput => scriptInputSchema.parse(values);

export const SCRIPT_TEMPLATES: ReadonlyArray<{ id: string; label: string; input: ScriptInput }> = [
  { id: 'empty', label: t('Empty script'), input: make({ name: 'New script', type: 'js' }) },
  {
    id: 'analytics',
    label: t('Google Analytics'),
    input: make({
      name: 'Google Analytics',
      type: 'html',
      consentCategory: 'statistics',
      code: `<!-- Replace G-XXXXXXXXXX with your measurement ID, in both places -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XXXXXXXXXX"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag() { dataLayer.push(arguments); }
  gtag('js', new Date());
  gtag('config', 'G-XXXXXXXXXX');
</script>`,
    }),
  },
  {
    id: 'tag-manager',
    label: t('Google Tag Manager'),
    input: make({
      name: 'Google Tag Manager',
      type: 'js',
      consentCategory: 'marketing',
      code: `// Replace GTM-XXXXXXX with your container ID
(function (w, d, s, l, i) {
  w[l] = w[l] || [];
  w[l].push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
  var f = d.getElementsByTagName(s)[0], j = d.createElement(s);
  j.async = true;
  j.src = 'https://www.googletagmanager.com/gtm.js?id=' + i;
  f.parentNode.insertBefore(j, f);
})(window, document, 'script', 'dataLayer', 'GTM-XXXXXXX');`,
    }),
  },
  {
    id: 'font',
    label: t('Custom font'),
    input: make({
      name: 'Custom font',
      type: 'css',
      code: `/* Upload the font in the theme, or give its address here */
@font-face {
  font-family: 'My Font';
  src: url('/fonts/my-font.woff2') format('woff2');
  font-display: swap;
}

body { font-family: 'My Font', sans-serif; }`,
    }),
  },
  {
    id: 'scroll-top',
    label: t('Scroll to top button'),
    input: make({
      name: 'Scroll to top',
      type: 'js',
      position: 'body_end',
      code: `var button = document.createElement('button');
button.type = 'button';
button.textContent = '↑';
button.setAttribute('aria-label', 'Scroll to top');
button.style.cssText = 'position:fixed;right:16px;bottom:16px;width:44px;height:44px;border-radius:50%;border:0;background:#111;color:#fff;cursor:pointer;display:none;z-index:1000';
button.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
document.body.appendChild(button);
window.addEventListener('scroll', function () { button.style.display = window.scrollY > 300 ? 'block' : 'none'; });`,
    }),
  },
];
