// Copying only the look of an element: its styling for all screens and states, its classes and
// custom CSS, and between elements of the same kind the style settings of the block

import { idReplacer, elementDomId } from '@pagepress/types';
import { z } from 'zod';
import type { EditorActions, EditorQuery } from './nodeTree';

export const STYLE_KEY = 'pagepress.style';

const LAYERS = ['advancedStyling', 'pseudoStateStyling', 'breakpointStyling'] as const;

/** Props of blocks that are not their look */
const CONTENT_PROPS = new Set<string>([
  ...LAYERS, 'metadata', 'elementMetadata', 'dynamicBindings', 'visibilityRules', 'globalElementId', 'children',
  'text', 'htmlContent', 'items', 'src', 'alt', 'url', 'href', 'linkUrl', 'target', 'linkTarget', 'rel', 'poster', 'source',
  'html', 'css', 'javascript', 'icon', 'iconName', 'iconBefore', 'iconAfter', 'heading', 'description', 'title', 'label',
  'htmlTag', 'listType', 'level',
]);

const styleSchema = z.object({
  type: z.string(),
  elementId: z.string(),
  layers: z.record(z.string(), z.record(z.string(), z.unknown())),
  block: z.record(z.string(), z.unknown()),
  appliedClasses: z.array(z.string()),
  customCSS: z.string(),
});

interface Metadata { elementId?: string; appliedClasses?: string[]; customCSS?: string }

/** False if there is nothing to take the style from */
export function copyStyle(query: EditorQuery): boolean {
  const id = query.getEvent('selected').first() as string | undefined;
  if (!id) return false;
  const { data } = query.node(id).get();
  const metadata = data.props.metadata as Metadata | undefined;
  localStorage.setItem(STYLE_KEY, JSON.stringify({
    type: data.name,
    elementId: elementDomId(id, data.props),
    layers: Object.fromEntries(LAYERS.flatMap((key) => (data.props[key] ? [[key, data.props[key]]] : []))),
    block: Object.fromEntries(Object.entries(data.props).filter(([key, value]) => !CONTENT_PROPS.has(key) && value !== undefined)),
    appliedClasses: metadata?.appliedClasses ?? [],
    customCSS: metadata?.customCSS ?? '',
  }));
  return true;
}

/** Returns how many elements got the style, or null if no style was copied */
export function pasteStyle(query: EditorQuery, actions: EditorActions, canWriteCode: boolean): number | null {
  const raw = localStorage.getItem(STYLE_KEY);
  if (raw === null) return null;
  const parsed = styleSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) return null;
  const style = parsed.data;

  const ids = [...query.getEvent('selected').all()].filter((id) => id !== 'ROOT');
  ids.forEach((id, i) => {
    const sameType = query.node(id).get().data.name === style.type;
    (i === 0 ? actions : actions.history.merge()).setProp(id, (props: Record<string, unknown>) => {
      for (const key of LAYERS) {
        if (style.layers[key]) props[key] = structuredClone(style.layers[key]);
        else delete props[key];
      }
      if (sameType) Object.assign(props, structuredClone(style.block));
      const metadata = { ...(props.metadata as Metadata | undefined) };
      metadata.appliedClasses = [...style.appliedClasses];
      // Custom CSS is code: without the permission the element keeps its own
      if (canWriteCode) {
        const rename = idReplacer(new Map([[style.elementId, elementDomId(id, props)]]));
        metadata.customCSS = rename(style.customCSS);
      }
      props.metadata = metadata;
    });
  });
  return ids.length;
}
