// PagePress v0.0.39 - 2026-12-31
// Stores uploaded files: streams them to a temporary file, checks what they are from their first bytes,
// removes location data and applies the rotation of photos, and makes WebP versions of images.
// Nothing is visible under its final name until every file of the upload is complete

import { createWriteStream, type Stats } from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { Transform, type Readable } from 'stream';
import { pipeline } from 'stream/promises';
import sharp, { type Sharp } from 'sharp';
import { MEDIA_VARIANT_WIDTHS, mediaKindOf, type MediaKind, type MediaVariant } from '@pagepress/types';
import { badRequest } from './errors.js';
import { detectFileType, type FileType } from './file-type.js';
import { sanitizeSvg } from './svg.js';

/** A photo with more pixels than this is refused before it is decoded, so that it cannot fill the memory */
export const MAX_IMAGE_PIXELS = 40_000_000;

/** Quality of the stored copy of a JPEG or WebP, and of the WebP versions */
const ORIGINAL_QUALITY = 92;
const VARIANT_QUALITY = 80;

/** Bytes read to decide what a file is. The longest signature is well within this */
const HEAD_BYTES = 64 * 1024;

export interface StoredFile {
  filename: string;
  mimeType: string;
  kind: MediaKind | null;
  size: number;
  width: number | null;
  height: number | null;
  variants: MediaVariant[];
}

export function variantFilename(base: string, width: number): string {
  return `${base}-w${width}.webp`;
}

/** The part of a name before the extension, which is the same for an original and its versions */
export function baseNameOf(filename: string): string {
  return path.basename(filename, path.extname(filename));
}

/** Creates the name of a new file. UUIDs never collide and never contain a path */
export function newBaseName(): string {
  return randomUUID();
}

/** The first bytes of a file, which decide its type */
async function readHead(file: string): Promise<Buffer> {
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Refuses a stream that grows past the limit. The error is turned into a 400 by the caller */
class TooLarge extends Error {}

/**
 * Writes an upload to a temporary file. Stops at `maxBytes`
 */
export async function receiveToTemp(source: Readable, dir: string, maxBytes: number): Promise<string> {
  const temp = path.join(dir, `.upload-${randomUUID()}.part`);
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > maxBytes) callback(new TooLarge());
      else callback(null, chunk);
    },
  });

  try {
    await pipeline(source, limit, createWriteStream(temp));
  } catch (error) {
    await fs.rm(temp, { force: true });
    if (error instanceof TooLarge) {
      throw badRequest(`File too large. The maximum is ${Math.floor(maxBytes / 1024 / 1024)} MB`);
    }
    throw error;
  }
  return temp;
}

/** The type of a file that is in a temporary place. Refuses what the library does not store */
export async function detectUpload(temp: string, allowedKinds: readonly MediaKind[]): Promise<FileType> {
  const type = detectFileType(await readHead(temp));
  const kind = type ? mediaKindOf(type.mime) : null;
  if (!type || !kind) {
    throw badRequest('File type not allowed: the content is not a supported image, PDF, video or audio file');
  }
  if (!allowedKinds.includes(kind)) {
    throw badRequest(`Files of this kind are not allowed on this site (${kind})`);
  }
  return type;
}

/** Pixel size of an image as sharp reads it. Null if it cannot be read */
async function measure(file: string): Promise<{ width: number; height: number } | null> {
  try {
    const meta = await sharp(file, { animated: true, limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
    return meta.width && meta.height ? { width: meta.width, height: meta.height } : null;
  } catch {
    return null;
  }
}

/** A photo with its rotation applied and no metadata. Every use starts from a new decoder */
function photo(file: string): Sharp {
  return sharp(file, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error' }).rotate();
}

/** A file that is written under a temporary name and renamed into place once everything is ready */
interface Pending {
  part: string;
  target: string;
}

/**
 * Stores a checked upload under `base` (no extension). Every output is written under a temporary
 * name first and renamed only when all of them exist, so a failed replacement leaves the old file.
 * `temp` is removed afterwards
 */
export async function storeUpload(options: {
  temp: string;
  type: FileType;
  base: string;
  dir: string;
}): Promise<StoredFile> {
  const { temp, type, base, dir } = options;
  const kind = mediaKindOf(type.mime);
  const filename = `${base}${type.ext}`;
  const pending: Pending[] = [];
  const stage = (name: string): Pending => {
    const entry = { part: path.join(dir, `${name}.${randomUUID()}.part`), target: path.join(dir, name) };
    pending.push(entry);
    return entry;
  };

  try {
    let result: StoredFile;
    if (type.mime === 'image/svg+xml') {
      // Only the clean copy is stored. The original bytes never reach the disk
      const clean = sanitizeSvg(await fs.readFile(temp, 'utf8'));
      if (!clean) throw badRequest('Invalid SVG file');
      const original = stage(filename);
      await fs.writeFile(original.part, clean);
      result = stored(filename, type, kind, Buffer.byteLength(clean), null, []);
    } else if (type.mime === 'image/jpeg' || type.mime === 'image/png' || type.mime === 'image/webp') {
      result = await stagePhoto({ temp, type, base, filename, stage });
    } else {
      // GIF (kept as it is, so that animation survives), PDF, video and audio
      const original = stage(filename);
      await fs.copyFile(temp, original.part);
      const size = (await fs.stat(original.part)).size;
      const dimensions = type.mime === 'image/gif' ? await measure(original.part) : null;
      result = stored(filename, type, kind, size, dimensions, []);
    }

    // Everything is ready: rename the files into place
    for (const entry of pending) await fs.rename(entry.part, entry.target);
    return result;
  } catch (error) {
    await removeFiles(pending.map((entry) => entry.part));
    throw error;
  } finally {
    await fs.rm(temp, { force: true });
  }
}

/** A photo that sharp refuses is the user's fault: too many pixels, or data it cannot decode */
function asUploadError(error: unknown): unknown {
  const message = error instanceof Error ? error.message : '';
  if (/pixel limit/i.test(message)) {
    return badRequest(`The image has more than ${MAX_IMAGE_PIXELS.toLocaleString('en-US')} pixels`);
  }
  if (/unsupported image format|corrupt|libpng|Input buffer|Input file/i.test(message)) {
    return badRequest('The image could not be read. Check that the file is not damaged');
  }
  return error;
}

async function stagePhoto(options: {
  temp: string;
  type: FileType;
  base: string;
  filename: string;
  stage: (name: string) => Pending;
}): Promise<StoredFile> {
  try {
    return await stagePhotoUnchecked(options);
  } catch (error) {
    throw asUploadError(error);
  }
}

async function stagePhotoUnchecked(options: {
  temp: string;
  type: FileType;
  base: string;
  filename: string;
  stage: (name: string) => Pending;
}): Promise<StoredFile> {
  const { temp, type, base, filename, stage } = options;

  // The stored copy: rotated as the photo was taken, with the location and camera data removed
  const format = type.mime === 'image/jpeg' ? 'jpeg' : type.mime === 'image/webp' ? 'webp' : 'png';
  const formatOptions = format === 'png' ? {} : { quality: ORIGINAL_QUALITY };
  const original = stage(filename);
  const info = await photo(temp).toFormat(format, formatOptions).toFile(original.part);

  const variants = await stageVariants(temp, base, info.width, stage);
  return stored(filename, type, 'image', info.size, { width: info.width, height: info.height }, variants);
}

/** WebP versions of a photo, one for each width of MEDIA_VARIANT_WIDTHS that is narrower than the original */
async function stageVariants(
  source: string,
  base: string,
  originalWidth: number,
  stage: (name: string) => Pending,
): Promise<MediaVariant[]> {
  const variants: MediaVariant[] = [];
  for (const width of MEDIA_VARIANT_WIDTHS) {
    if (width >= originalWidth) continue;
    const name = variantFilename(base, width);
    const version = stage(name);
    const out = await photo(source)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: VARIANT_QUALITY })
      .toFile(version.part);
    variants.push({ width: out.width, height: out.height, filename: name, size: out.size });
  }
  return variants;
}

/**
 * Makes the versions of a photo that is already stored, for uploads from before they existed.
 * `source` is the stored original, already rotated, so `originalWidth` is its width after rotation
 */
export async function createVariants(options: {
  source: string;
  base: string;
  dir: string;
  originalWidth: number;
}): Promise<MediaVariant[]> {
  const pending: Pending[] = [];
  const stage = (name: string): Pending => {
    const entry = { part: path.join(options.dir, `${name}.${randomUUID()}.part`), target: path.join(options.dir, name) };
    pending.push(entry);
    return entry;
  };
  try {
    const variants = await stageVariants(options.source, options.base, options.originalWidth, stage);
    for (const entry of pending) await fs.rename(entry.part, entry.target);
    return variants;
  } catch (error) {
    await removeFiles(pending.map((entry) => entry.part));
    throw error;
  }
}

/** Width and height of a stored photo as it is shown: the EXIF rotation swaps them for quarter turns */
export async function photoSize(file: string): Promise<{ width: number; height: number } | null> {
  const meta = await sharp(file, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
  if (!meta.width || !meta.height) return null;
  const turned = (meta.orientation ?? 1) >= 5;
  return turned ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
}

function stored(
  filename: string,
  type: FileType,
  kind: MediaKind | null,
  size: number,
  dimensions: { width: number; height: number } | null,
  variants: MediaVariant[],
): StoredFile {
  return {
    filename,
    mimeType: type.mime,
    kind,
    size,
    width: dimensions?.width ?? null,
    height: dimensions?.height ?? null,
    variants,
  };
}

/** Removes files of the library, ignoring the ones that are already gone */
export async function removeFiles(filenames: string[]): Promise<void> {
  await Promise.all(filenames.map((file) => fs.rm(file, { force: true })));
}

/** Every file a stored item is made of: the original and its versions */
export function filesOf(item: { filename: string; variants: Array<{ filename: string }> }): string[] {
  return [item.filename, ...item.variants.map((variant) => variant.filename)];
}

/** File size of a path, or null if it is missing */
export async function fileStat(file: string): Promise<Stats | null> {
  try {
    return await fs.stat(file);
  } catch {
    return null;
  }
}
