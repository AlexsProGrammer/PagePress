import { z } from 'zod';
import { localUploadUrl, mediaSrcset } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { safeUrl } from '../safety.js';
import { decls, length, scalar, textProp, value } from '../values.js';

/** How wide the image is shown, for the browser to choose a version of it */
function imageSizes(width: unknown): string {
  if (typeof width === 'number') return `${width}px`;
  return width === 'full' ? '100vw' : '(max-width: 1920px) 100vw, 1920px';
}

function View({ props, attrs, env, overlay, placeholder }: ViewProps) {
  const src = localUploadUrl(safeUrl(props.src));
  // The library knows the size and the alternative text of an upload
  const item = src ? env.media?.(src) : undefined;
  // An empty alternative text is taken from the library, if it has one
  const alt = textProp(props.alt, 'Image') || item?.altText || '';

  if (!src) {
    if (placeholder) return <div {...attrs}>{overlay}{placeholder}</div>;
    // The alternative text, or nothing
    return alt ? <div {...attrs}>{alt}</div> : null;
  }

  const srcset = item ? mediaSrcset(item) : '';
  const responsive = srcset ? { srcSet: srcset, sizes: imageSizes(props.width) } : {};
  const size = item?.width ? { width: item.width, height: item.height ?? undefined } : {};
  const focus = item?.focalPoint ? { style: { objectPosition: `${item.focalPoint.x}% ${item.focalPoint.y}%` } } : {};
  // Only the first image is loaded at once. Its priority tells the browser that it matters most
  const loading = env.mode !== 'server'
    ? {}
    : env.firstImage
      ? { fetchPriority: 'high' as const, decoding: 'async' as const }
      : { loading: 'lazy' as const, decoding: 'async' as const };

  return (
    <div className="pp-wrap">
      {overlay}
      <img {...size} {...responsive} {...focus} {...attrs} src={src} alt={alt} {...loading} />
    </div>
  );
}

export const Image = defineBlock({
  name: 'Image',
  version: 1,
  label: 'Image',
  icon: 'Image',
  category: 'media',
  palette: { id: 'image', description: 'Image with options' },
  defaults: {
    src: '',
    alt: 'Image',
    width: 'full',
    height: 'auto',
    objectFit: 'cover',
    borderRadius: 0,
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    src: scalar, alt: scalar, width: scalar, height: scalar, objectFit: scalar, borderRadius: scalar, className: scalar,
  }),
  controls: {
    src: {
      type: 'image', accept: 'image', label: 'Image URL', dynamic: ['image', 'url'], preview: true, altProp: 'alt',
      placeholder: 'Enter URL or select...',
    },
    alt: {
      type: 'text', label: 'Alt Text', dynamic: ['text'], placeholder: 'Describe the image...',
      hint: () => 'Important for accessibility and SEO',
    },
    objectFit: {
      type: 'select', label: 'Object Fit', fallback: 'cover', hint: () => 'How the image fits within its container',
      options: [{ value: 'cover', label: 'Cover' }, { value: 'contain', label: 'Contain' }, { value: 'fill', label: 'Fill' }, { value: 'none', label: 'None' }],
    },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => {
    const { width = 'full', height = 'auto' } = props;
    const box = {
      'width': typeof width === 'number' ? `${width}px` : width === 'full' ? '100%' : 'auto',
      'height': typeof height === 'number' ? `${height}px` : 'auto',
      'border-radius': length(props.borderRadius ?? 0),
    };
    if (props.src) return { root: decls({ ...box, 'object-fit': value(props.objectFit) ?? 'cover' }) };

    // No image chosen: a box with the alternative text
    return {
      root: decls({
        ...box,
        'height': box.height === 'auto' ? '100px' : box.height,
        'display': 'flex',
        'align-items': 'center',
        'justify-content': 'center',
        'padding': '16px',
        'background-color': 'hsl(0 0% 96.1% / 0.5)',
        'color': 'hsl(0 0% 45.1%)',
        'font-size': '14px',
        'line-height': '1.4286',
      }),
    };
  },
  View,
});
