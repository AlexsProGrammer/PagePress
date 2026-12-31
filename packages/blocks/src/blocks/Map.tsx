// A map from OpenStreetMap, which is loaded only when the visitor asks for it

import { z } from 'zod';
import { colorRef } from '@pagepress/types';
import { defineBlock, type Props, type ViewProps } from '../define.js';
import { scalar, textProp } from '../values.js';

const bounded = (input: unknown, fallback: number, limit: number) => {
  const number = Number(input === '' || input === undefined || input === null ? fallback : input);
  return Number.isFinite(number) ? Math.min(Math.max(number, -limit), limit) : fallback;
};

export function mapAddresses(props: Props): { embed: string; link: string } {
  const lat = bounded(props.latitude, 48.2082, 85);
  const lon = bounded(props.longitude, 16.3738, 180);
  const zoom = Math.round(Math.min(Math.max(Number(props.zoom) || 14, 1), 19));
  // Half the width of the shown part in degrees
  const span = 180 / 2 ** zoom;
  const box = [lon - span, lat - span / 2, lon + span, lat + span / 2].map((n) => n.toFixed(5)).join('%2C');
  return {
    embed: `https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${lat}%2C${lon}`,
    link: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${zoom}/${lat}/${lon}`,
  };
}

function View({ props, attrs, overlay, env }: ViewProps) {
  const { embed, link } = mapAddresses(props);
  const title = textProp(props.title, 'Map') || 'Map';
  return (
    <div {...attrs} data-pp-map="" data-pp-src={embed} data-pp-title={title}>
      {overlay}
      <div className="pp-map-consent">
        <p>{textProp(props.text, 'The map is loaded from OpenStreetMap, which then receives your IP address.')}</p>
        <button type="button" className="pp-map-load" hidden={env.mode !== 'builder' && !env.canvas}>Load map</button>
        <a href={link} rel="noreferrer noopener" target="_blank">Open {title} on OpenStreetMap</a>
      </div>
    </div>
  );
}

const script = `(function(){
[].forEach.call(document.querySelectorAll('[data-pp-map]'),function(root){
var button=root.querySelector('.pp-map-load');if(!button||root.hasAttribute('data-pp-js'))return;
root.setAttribute('data-pp-js','');button.hidden=false;
button.addEventListener('click',function(){var frame=document.createElement('iframe');
frame.src=root.getAttribute('data-pp-src');frame.title=root.getAttribute('data-pp-title');frame.loading='lazy';
var box=root.querySelector('.pp-map-consent');box.textContent='';box.appendChild(frame);box.className='pp-map-frame';frame.tabIndex=0;frame.focus()})})})();`;

export const MapBlock = defineBlock({
  name: 'Map',
  version: 1,
  label: 'Map',
  icon: 'MapPin',
  category: 'media',
  palette: { id: 'map', description: 'OpenStreetMap, loaded after consent' },
  defaults: {
    latitude: '48.2082', longitude: '16.3738', zoom: 14, title: 'Map', height: 360,
    text: 'The map is loaded from OpenStreetMap, which then receives your IP address.',
    className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined,
  },
  schema: z.object({ latitude: scalar, longitude: scalar, zoom: scalar, title: scalar, text: scalar, height: scalar, className: scalar }),
  controls: {
    latitude: { type: 'text', label: 'Latitude' },
    longitude: { type: 'text', label: 'Longitude' },
    zoom: { type: 'number', label: 'Zoom', fallback: 14, min: 1, max: 19, step: 1 },
    height: { type: 'number', label: 'Height', suffix: 'px', fallback: 360, min: 160, max: 800, step: 20 },
    title: { type: 'text', label: 'Name of the place' },
    text: { type: 'text', label: 'Text before loading' },
  },
  accepts: false,
  css: (props) => {
    const height = `${Math.min(Math.max(Number(props.height) || 360, 160), 1000)}px`;
    return {
      root: { 'width': '100%', 'min-height': height },
      parts: {
        ' > .pp-map-consent': {
          'display': 'flex', 'flex-direction': 'column', 'gap': '10px', 'align-items': 'center', 'justify-content': 'center', 'text-align': 'center',
          'min-height': height, 'padding': '20px', 'border': `1px solid ${colorRef('border')}`, 'border-radius': '8px',
        },
        ' .pp-map-load': { 'padding': '8px 16px', 'cursor': 'pointer' },
        ' > .pp-map-frame > iframe': { 'display': 'block', 'width': '100%', 'height': height, 'border': '0' },
      },
    };
  },
  View,
  script,
});
