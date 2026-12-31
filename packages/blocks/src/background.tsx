// A background video and a coloured layer over it for containers. The video only starts for visitors
// who have not asked for less motion, and can be paused. Without JavaScript its poster is shown

import { localUploadUrl, type CssDecls } from '@pagepress/types';
import { z } from 'zod';
import type { Control, Props } from './define.js';
import { safeUrl } from './safety.js';
import { decls, scalar, value } from './values.js';

export const backgroundShape = {
  backgroundVideo: scalar, backgroundPoster: scalar, overlayColor: scalar, overlayOpacity: scalar,
} satisfies Record<string, z.ZodType>;

export const backgroundControls: Record<string, Control> = {
  backgroundVideo: { type: 'media', accept: 'video', label: 'Background video', group: 'Background video and overlay', placeholder: 'A video file, such as MP4' },
  backgroundPoster: { type: 'image', accept: 'image', label: 'Picture while the video is not playing' },
  overlayColor: { type: 'color', label: 'Overlay colour' },
  overlayOpacity: { type: 'number', label: 'Overlay strength', suffix: '%', fallback: 50, min: 0, max: 100, step: 5 },
};

const videoUrl = (props: Props) => localUploadUrl(safeUrl(props.backgroundVideo));

export const hasBackgroundLayers = (props: Props): boolean => !!videoUrl(props) || !!value(props.overlayColor);

export function BackgroundLayers({ props }: { props: Props }) {
  const video = videoUrl(props);
  return (
    <>
      {video && (
        <video className="pp-bg-video" src={video} poster={localUploadUrl(safeUrl(props.backgroundPoster)) || undefined}
          muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1} />
      )}
      {value(props.overlayColor) && <div className="pp-bg-overlay" aria-hidden="true" />}
    </>
  );
}

const fill = { 'position': 'absolute', 'inset': '0', 'width': '100%', 'height': '100%', 'z-index': '-1', 'pointer-events': 'none' };

/** Only for elements that use them, so that other pages stay as they were */
export function backgroundRules(props: Props): { root: CssDecls; parts: Record<string, CssDecls> } {
  if (!hasBackgroundLayers(props)) return { root: {}, parts: {} };
  const opacity = Number(props.overlayOpacity ?? 50);
  return {
    root: { 'position': 'relative', 'isolation': 'isolate', 'overflow': 'hidden' },
    parts: {
      ...(videoUrl(props) && {
        ' > .pp-bg-video': { ...fill, 'object-fit': 'cover' },
        ' > .pp-bg-pause': {
          'position': 'absolute', 'right': '8px', 'bottom': '8px', 'padding': '4px 10px', 'border': '0', 'border-radius': '4px',
          'background-color': 'rgba(0,0,0,0.6)', 'color': '#ffffff', 'font-size': '13px', 'cursor': 'pointer',
        },
      }),
      ...(value(props.overlayColor) && {
        ' > .pp-bg-overlay': decls({ ...fill, 'background-color': value(props.overlayColor), 'opacity': String(Math.min(Math.max(opacity, 0), 100) / 100) }),
      }),
    },
  };
}

const BACKGROUND_SCRIPT = `(function(){
if(window.ppBg)return;window.ppBg=1;
[].forEach.call(document.querySelectorAll('.pp-bg-video'),function(v){
var still=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
var b=document.createElement('button');b.type='button';b.className='pp-bg-pause';
function label(){b.textContent=v.paused?'Play background video':'Pause background video'}
b.addEventListener('click',function(){if(v.paused){var p=v.play();if(p)p.catch(function(){})}else v.pause()});
v.addEventListener('play',label);v.addEventListener('pause',label);label();
v.parentNode.appendChild(b);
if(!still){v.muted=true;var p=v.play();if(p)p.catch(function(){})}})})();`;

export const backgroundScript = (props: Props): string | undefined => (videoUrl(props) ? BACKGROUND_SCRIPT : undefined);
