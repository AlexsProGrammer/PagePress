// A video that opens in a window. Nothing is loaded from YouTube or Vimeo before the click: the page
// shows a picture of its own and a link, which also works without JavaScript

import { z } from 'zod';
import { localUploadUrl, videoSource } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { safeUrl } from '../safety.js';
import { scalar, textProp } from '../values.js';

/** Only a picture of this site, so that the preview asks nobody else */
function localPicture(url: unknown): string {
  const local = localUploadUrl(safeUrl(url));
  return /^\/(?!\/)/.test(local) ? local : '';
}

function View({ props, attrs, overlay }: ViewProps) {
  const video = videoSource({ ...props, autoplay: true });
  const label = textProp(props.label, 'Play video') || 'Play video';
  const poster = localPicture(props.posterImage);
  let href = '';
  let embed = '';
  let file = '';
  if (video.kind === 'embed') {
    embed = video.src.replace('https://www.youtube.com/', 'https://www.youtube-nocookie.com/');
    href = safeUrl(props.url ?? 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  } else if (video.kind === 'file') {
    file = localUploadUrl(safeUrl(video.src));
    href = file;
  }
  return (
    <div {...attrs} data-pp-vpop="" data-pp-embed={embed || undefined} data-pp-file={file || undefined}>
      {overlay}
      {href
        ? (
          <a className="pp-vp-open" href={href}>
            {poster && <img src={poster} alt="" loading="lazy" />}
            <span className="pp-vp-play"><span aria-hidden="true">▶ </span>{label}</span>
          </a>
        )
        : <div className="pp-vp-open">{video.kind === 'invalid' ? video.message : 'No video chosen'}</div>}
    </div>
  );
}

const script = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-vpop]'),function(root){
var link=root.querySelector(':scope>a.pp-vp-open');if(!link||root.hasAttribute('data-pp-js')||!window.HTMLDialogElement)return;
root.setAttribute('data-pp-js','');link.setAttribute('role','button');link.setAttribute('aria-haspopup','dialog');
link.addEventListener('keydown',function(e){if(e.key===' '){e.preventDefault();link.click()}});
link.addEventListener('click',function(e){e.preventDefault();
var dialog=document.createElement('dialog');dialog.className='pp-vp-dialog';dialog.setAttribute('aria-label',link.textContent.replace('▶','').trim());
var close=document.createElement('button');close.type='button';close.textContent='✕ Close';close.addEventListener('click',function(){dialog.close()});
var embed=root.getAttribute('data-pp-embed'),player=document.createElement(embed?'iframe':'video');
player.src=embed||root.getAttribute('data-pp-file');
if(embed){player.title=dialog.getAttribute('aria-label');player.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';player.allowFullscreen=true}
else{player.controls=true;player.autoplay=true}
dialog.appendChild(close);dialog.appendChild(player);root.appendChild(dialog);
dialog.addEventListener('close',function(){dialog.remove();link.focus()});
dialog.showModal()})})})();`;

export const VideoPopup = defineBlock({
  name: 'VideoPopup',
  version: 1,
  label: 'Video Popup',
  icon: 'CirclePlay',
  category: 'media',
  palette: { id: 'video-popup', description: 'A video in a window, loaded only after a click' },
  defaults: {
    source: 'youtube', url: '', posterImage: '', label: 'Play video', width: '100%',
    className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined,
  },
  schema: z.object({ source: scalar, url: scalar, posterImage: scalar, label: scalar, className: scalar }),
  controls: {
    source: {
      type: 'select', label: 'Source Type', fallback: 'youtube',
      options: [{ value: 'youtube', label: 'YouTube' }, { value: 'vimeo', label: 'Vimeo' }, { value: 'mp4', label: 'Video file' }],
    },
    url: { type: 'text', label: 'Video address', placeholder: 'https://www.youtube.com/watch?v=...' },
    posterImage: { type: 'image', accept: 'image', label: 'Preview picture', preview: true, hint: () => 'A picture from the media library' },
    label: { type: 'text', label: 'Button text' },
  },
  accepts: false,
  css: () => ({
    root: { 'width': '100%' },
    parts: {
      ' > .pp-vp-open': {
        'display': 'grid', 'place-items': 'center', 'aspect-ratio': '16 / 9', 'position': 'relative', 'overflow': 'hidden',
        'background-color': '#1f2937', 'color': '#ffffff', 'text-decoration': 'none', 'border-radius': '8px',
      },
      ' > .pp-vp-open > img': { 'position': 'absolute', 'inset': '0', 'width': '100%', 'height': '100%', 'object-fit': 'cover' },
      ' > .pp-vp-open > .pp-vp-play': { 'position': 'relative', 'padding': '10px 20px', 'border-radius': '999px', 'background-color': 'rgba(0,0,0,0.7)' },
      ' > .pp-vp-dialog': { 'width': 'min(60rem, 94vw)', 'max-width': '94vw', 'padding': '8px', 'border': '0', 'background-color': '#000000', 'color': '#ffffff' },
      ' > .pp-vp-dialog::backdrop': { 'background-color': 'rgba(0,0,0,0.75)' },
      ' > .pp-vp-dialog > button': { 'display': 'block', 'margin': '0 0 8px auto', 'background': 'none', 'border': '0', 'color': '#ffffff', 'cursor': 'pointer' },
      ' > .pp-vp-dialog > iframe': { 'width': '100%', 'aspect-ratio': '16 / 9', 'border': '0' },
      ' > .pp-vp-dialog > video': { 'width': '100%', 'max-height': '80vh' },
    },
  }),
  View,
  script,
});
