// PagePress v0.0.35 - 2026-12-30
// How a file of the library is named, sized and previewed in the admin

import type { MediaItem, MediaKind, MediaUsage } from '@/api';
import { t } from '@/i18n';

export const KIND_LABELS: Record<MediaKind, string> = {
  image: t('Image'),
  video: t('Video'),
  audio: t('Audio'),
  document: t('Document'),
};

export const KIND_PLURALS: Record<MediaKind, string> = {
  image: t('Images'),
  video: t('Videos'),
  audio: t('Audio'),
  document: t('Documents'),
};

const KIND_ICONS: Record<MediaKind, string> = {
  image: '🖼️',
  video: '🎬',
  audio: '🎵',
  document: '📄',
};

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export function kindIcon(kind: MediaKind | null): string {
  return kind ? KIND_ICONS[kind] : '📎';
}

/** The smallest version that is at least 400 px wide, which is enough for a thumbnail */
export function thumbnailUrl(item: MediaItem): string {
  if (item.kind !== 'image') return item.url;
  const thumb = [...item.variants].sort((a, b) => a.width - b.width).find((variant) => variant.width >= 400);
  return thumb ? `/uploads/${encodeURIComponent(thumb.filename)}` : item.url;
}

export function dimensionsOf(item: MediaItem): string {
  return item.width && item.height ? `${item.width} × ${item.height}` : '';
}

export function formatDate(value: string | Date): string {
  return new Date(value).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** An image without alternative text is shown with a warning */
export function missesAltText(item: MediaItem): boolean {
  return item.kind === 'image' && !item.altText;
}

const USAGE_LABELS: Record<MediaUsage['type'], string> = {
  page: t('Page'),
  entry: t('Entry'),
  section_template: t('Section template'),
  global_element: t('Global element'),
  setting: t('Setting'),
  theme: t('Theme'),
};

/** Where a file is used, in words */
export function describeUsage(usage: MediaUsage): string {
  if (usage.type === 'theme') return USAGE_LABELS.theme;
  if (usage.type === 'setting') return `${USAGE_LABELS.setting}: ${usage.name}`;
  const state = usage.state === 'draft' ? ' (draft)' : usage.state === 'both' ? ' (live and draft)' : '';
  return `${USAGE_LABELS[usage.type]}: ${usage.name}${state}`;
}
