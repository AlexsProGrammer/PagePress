// PagePress v0.0.30 - 2026-12-30
// Video component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { localUploadUrl, videoSource } from '@pagepress/types';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC } from 'react';
import { VideoSettings } from './Video.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * Video component props
 */
export interface VideoProps {
  source?: 'youtube' | 'vimeo' | 'mp4' | 'upload';
  url?: string;
  posterImage?: string;
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  controls?: boolean;
  aspectRatio?: '16:9' | '4:3' | '1:1' | '21:9';
  width?: string;
  className?: string;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Video component - YouTube, Vimeo, MP4 with poster image
 */
export const Video: FC<VideoProps> & { craft?: Record<string, unknown> } = ({
  source,
  url,
  posterImage = '',
  autoplay = false,
  muted = false,
  loop = false,
  controls = true,
}) => {
  const { isPreviewMode } = useBuilderStore();

  const {
    connectors: { connect, drag },
    id,
  } = useNode((node) => ({
    id: node.id,
  }));

  const { isSelected, isHovered } = useEditor((state) => ({
    isSelected: state.events.selected.has(id),
    isHovered: state.events.hovered.has(id),
  }));

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Video');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  const video = videoSource({ source, url, autoplay, muted, loop, controls });

  return (
    <div
      ref={(ref) => {
        if (ref) connect(drag(ref));
      }}
      id={elementId}
      className={cn(transition, className)}
      style={editorOutline(editor)}
      {...attributes}
    >
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Video
        </span>
      )}
      <div className="pp-video-frame">
        {video.kind === 'invalid' && <div className="pp-video-error">{video.message}</div>}
        {video.kind === 'embed' && (
          <iframe
            src={video.src}
            title={video.title}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
          />
        )}
        {video.kind === 'file' && (
          <video
            src={localUploadUrl(video.src) || undefined}
            poster={posterImage || undefined}
            autoPlay={autoplay}
            muted={muted}
            loop={loop}
            controls={controls}
            playsInline
          >
            <track kind="captions" />
            Your browser does not support the video tag.
          </video>
        )}

        {/* Edit mode overlay - intercepts clicks for element selection */}
        {!isPreviewMode && (
          <div
            className="z-10 cursor-pointer"
            style={{ background: isSelected ? 'rgba(37, 99, 235, 0.05)' : 'transparent' }}
            title="Click to select, right-click for options"
          />
        )}
      </div>
    </div>
  );
};

/**
 * Craft.js configuration
 */
Video.craft = {
  displayName: 'Video',
  props: {
    source: 'youtube',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    posterImage: '',
    autoplay: false,
    muted: false,
    loop: false,
    controls: true,
    aspectRatio: '16:9',
    width: '100%',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: VideoSettings,
  },
  rules: {
    canDrag: () => true,
    canMoveIn: () => false, // Leaf node - no children
  },
};
