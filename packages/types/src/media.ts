import type { Access } from './members.js';
// PagePress v0.0.35 - 2026-12-30
// The media library in one place: kinds, the stored shape, the public address and the srcset of an image.
// The API stores and serves files with it, the renderer and the admin read it

import { z } from 'zod';

/** What a file is for the library. Documents are PDFs for now */
export const MEDIA_KINDS = ['image', 'video', 'audio', 'document'] as const;
export type MediaKind = typeof MEDIA_KINDS[number];

/** The kind of a MIME type, or null if the library does not know it */
export function mediaKindOf(mimeType: string): MediaKind | null {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType === 'application/pdf') return 'document';
  return null;
}

/** Widths of the WebP versions made for each image. A version is never wider than the original */
export const MEDIA_VARIANT_WIDTHS = [400, 800, 1200, 1920] as const;

/** Where the focus of a cropped image lies, in percent of the width and height */
export const focalPointSchema = z.strictObject({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});
export type FocalPoint = z.infer<typeof focalPointSchema>;

export interface MediaVariant {
  width: number;
  height: number;
  filename: string;
  size: number;
}

/** A file of the library, as the API returns it */
export interface MediaItem {
  id: string;
  filename: string;
  originalName: string;
  title: string | null;
  /** Who can see the file. Null means everyone */
  access?: Access | null;
  /** Always the address on this site, `/uploads/<filename>`, so that it works after a change of domain */
  url: string;
  mimeType: string;
  kind: MediaKind | null;
  size: number;
  /** Set for images and videos that the server could measure */
  width: number | null;
  height: number | null;
  altText: string | null;
  folderId: string | null;
  focalPoint: FocalPoint | null;
  variants: MediaVariant[];
  uploadedBy: string;
  createdAt: Date | string;
}

export interface MediaFolder {
  id: string;
  name: string;
  createdAt: string | Date;
  /** Files in the folder */
  files: number;
}

/**
 * One place that links to a file. `state` tells whether the live version, the draft or both use it.
 * Revisions are history and are not listed
 */
export interface MediaUsage {
  type: 'page' | 'entry' | 'section_template' | 'global_element' | 'setting' | 'theme';
  id: string | null;
  name: string;
  state: 'published' | 'draft' | 'both' | null;
}

/** The address of a stored file, relative to the site */
export function uploadUrl(filename: string, restricted = false): string {
  return `/${restricted ? 'pp-files' : 'uploads'}/${encodeURIComponent(filename)}`;
}

/**
 * The srcset of an image: its versions and the original, with their real widths.
 * Empty when the size is not known, so that the browser uses `src`
 */
export function mediaSrcset(item: Pick<MediaItem, 'url' | 'width' | 'variants'>): string {
  if (!item.width) return '';
  const candidates = [
    ...item.variants.map((variant) => ({ url: uploadUrl(variant.filename), width: variant.width })),
    { url: item.url, width: item.width },
  ];
  return candidates
    .sort((a, b) => a.width - b.width)
    .map((candidate) => `${candidate.url} ${candidate.width}w`)
    .join(', ');
}

/** The file of the library that an address points to, if it is one of this site's uploads */
export function uploadFilenameOf(url: string): string | null {
  const match = /^\/uploads\/([^/?#]+)$/.exec(url);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}
