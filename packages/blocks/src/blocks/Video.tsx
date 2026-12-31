import { z } from 'zod';
import { localUploadUrl, videoSource } from '@pagepress/types';
import { defineBlock, type ViewProps } from '../define.js';
import { safeUrl } from '../safety.js';
import { decls, flag, length, pick, scalar } from '../values.js';

const DEFAULT_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

function View({ props, attrs, env, overlay, extra }: ViewProps) {
  const video = videoSource(props);
  let inner;

  if (video.kind === 'invalid') {
    inner = <div className="pp-video-error">{video.message}</div>;
  } else if (video.kind === 'embed') {
    inner = (
      <iframe
        src={video.src}
        title={video.title}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        loading={env.mode === 'server' ? 'lazy' : undefined}
      />
    );
  } else {
    inner = (
      <video
        controls={props.controls !== false}
        autoPlay={!!props.autoplay}
        loop={!!props.loop}
        muted={!!props.muted}
        playsInline
        src={localUploadUrl(safeUrl(video.src)) || undefined}
        poster={safeUrl(props.posterImage) || undefined}
      >
        Your browser does not support the video tag.
      </video>
    );
  }

  return (
    <div {...attrs}>
      {overlay}
      <div className="pp-video-frame">{inner}{extra}</div>
    </div>
  );
}

const ASPECT_RATIOS: Record<string, string> = { '16:9': '56.25%', '4:3': '75%', '1:1': '100%', '21:9': '42.86%' };

const fromLibrary = (p: Record<string, unknown>) => p.source === 'mp4' || p.source === 'upload';

export const Video = defineBlock({
  name: 'Video',
  version: 1,
  label: 'Video',
  icon: 'Video',
  category: 'media',
  palette: { id: 'video', description: 'YouTube/Vimeo/MP4 embed' },
  defaults: {
    source: 'youtube',
    url: DEFAULT_URL,
    posterImage: '',
    autoplay: false,
    muted: false,
    loop: false,
    controls: true,
    aspectRatio: '16:9',
    width: '100%',
    className: '',
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  schema: z.object({
    source: scalar, url: scalar, posterImage: scalar, autoplay: flag, muted: flag, loop: flag, controls: flag,
    aspectRatio: scalar, width: scalar, className: scalar,
  }),
  controls: {
    source: {
      type: 'select', label: 'Source Type', fallback: 'youtube',
      options: [
        { value: 'youtube', label: 'YouTube' }, { value: 'vimeo', label: 'Vimeo' },
        { value: 'mp4', label: 'MP4 URL' }, { value: 'upload', label: 'Uploaded Video' },
      ],
    },
    youtubeUrl: {
      type: 'text', prop: 'url', label: 'YouTube URL', placeholder: 'https://www.youtube.com/watch?v=...',
      showIf: (p) => (p.source ?? 'youtube') === 'youtube',
    },
    vimeoUrl: {
      type: 'text', prop: 'url', label: 'Vimeo URL', placeholder: 'https://vimeo.com/...',
      showIf: (p) => p.source === 'vimeo',
    },
    mp4Url: {
      type: 'text', prop: 'url', label: 'MP4 URL', placeholder: 'https://example.com/video.mp4',
      showIf: (p) => p.source === 'mp4',
    },
    uploadUrl: {
      type: 'media', accept: 'video', prop: 'url', label: 'Video File', readOnly: true,
      placeholder: 'Select from media library...', showIf: (p) => p.source === 'upload',
    },
    posterImage: {
      type: 'image', accept: 'image', label: 'Poster Image', placeholder: 'Select poster image...', showIf: fromLibrary,
    },
    controls: { type: 'switch', label: 'Show Controls', fallback: true },
    autoplay: { type: 'switch', label: 'Autoplay', fallback: false },
    muted: { type: 'switch', label: 'Muted', fallback: false },
    loop: {
      type: 'switch', label: 'Loop', fallback: false,
      hint: (p) => (p.autoplay && !p.muted ? 'Note: Most browsers require videos to be muted for autoplay to work.' : undefined),
    },
    aspectRatio: {
      type: 'select', label: 'Aspect Ratio', fallback: '16:9',
      options: [
        { value: '16:9', label: '16:9 (Widescreen)' }, { value: '4:3', label: '4:3 (Standard)' },
        { value: '1:1', label: '1:1 (Square)' }, { value: '21:9', label: '21:9 (Ultrawide)' },
      ],
    },
    width: { type: 'unit', label: 'Width', fallback: '100%', units: ['%', 'px', 'vw'] },
    className: { type: 'text', label: 'Custom Classes', placeholder: 'Enter Tailwind classes...' },
  },
  accepts: false,
  css: (props) => ({
    root: decls({ 'position': 'relative', 'width': length(props.width ?? '100%') ?? '100%' }),
    parts: {
      ' > .pp-video-frame': {
        'position': 'relative',
        'width': '100%',
        'overflow': 'hidden',
        'background-color': 'hsl(0 0% 96.1%)',
        'padding-bottom': pick(ASPECT_RATIOS, props.aspectRatio, '16:9'),
      },
      ' > .pp-video-frame > *': {
        'position': 'absolute',
        'inset': '0',
        'width': '100%',
        'height': '100%',
        'border': '0',
      },
      ' > .pp-video-frame > video': { 'object-fit': 'cover' },
      ' > .pp-video-frame > .pp-video-error': {
        'display': 'flex',
        'align-items': 'center',
        'justify-content': 'center',
        'font-size': '14px',
        'color': 'hsl(0 0% 45.1%)',
      },
    },
  }),
  View,
});
