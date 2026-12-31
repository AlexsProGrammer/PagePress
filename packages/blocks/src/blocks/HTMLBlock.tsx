import { z } from 'zod';
import { defineBlock, type Props, type ViewProps } from '../define.js';
import { safeCss, safeHtml, safeScript } from '../safety.js';
import { decls, length, scalar } from '../values.js';

const code = (input: unknown) => (typeof input === 'string' ? input : '');

function hasCode(props: Props): boolean {
  return [props.html, props.css, props.javascript].some((part) => code(part).trim() !== '');
}

function View({ props, attrs, env, overlay, placeholder }: ViewProps) {
  const html = code(props.html);
  const css = code(props.css);
  const javascript = code(props.javascript);

  if (!hasCode(props)) {
    return env.mode === 'builder' ? <div {...attrs}>{overlay}{placeholder}</div> : null;
  }

  // Inside the admin, code of a Code Block must not run. Rendered by the server for the canvas,
  // it does not restyle anything either
  if (env.canvas) {
    return <div {...attrs}><div dangerouslySetInnerHTML={safeHtml(env, 'rich', html)} /></div>;
  }

  // Code Blocks hold code on purpose. Who may write it is checked when saving (code-guard.ts).
  const styles = css ? `<style>${safeCss(css)}</style>` : '';
  return (
    <div {...attrs}>
      {overlay}
      <div dangerouslySetInnerHTML={safeHtml(env, 'code', html, { prefix: styles })} />
      {/* Scripts run on the public page only */}
      {javascript && env.mode === 'server' && <script dangerouslySetInnerHTML={{ __html: safeScript(javascript) }} />}
    </div>
  );
}

export const HTMLBlock = defineBlock({
  name: 'HTMLBlock',
  version: 1,
  label: 'Code Block',
  icon: 'Code2',
  category: 'advanced',
  palette: { id: 'html', description: 'Custom HTML/CSS/JS' },
  defaults: {
    html: '',
    css: '',
    javascript: '',
    minHeight: 60,
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({ html: scalar, css: scalar, javascript: scalar, minHeight: scalar, className: scalar }),
  controls: {
    minHeight: { type: 'number', label: 'Min Height', suffix: 'px', fallback: 60, min: 0, max: 500, step: 10 },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => ({ root: decls({ 'position': 'relative', 'min-height': length(props.minHeight ?? 60) }) }),
  View,
});
