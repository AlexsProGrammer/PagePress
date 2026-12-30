// PagePress v0.0.31 - 2026-12-30
// Font files stored on this server, so that visitors never ask another domain for them

import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { installedFontSchema, type FontFace, type InstalledFont } from '@pagepress/types';
import { getFontsDir } from './db.js';
import { badRequest } from './errors.js';

export const MAX_FONT_BYTES = 2 * 1024 * 1024;

const CSS_HOST = 'https://fonts.googleapis.com';
const FILE_HOST = 'https://fonts.gstatic.com/';
/** Google sends WOFF2 only to a browser that is known to read it */
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
/** The character sets that are stored. Others would multiply the files */
const SUBSETS = new Set(['latin', 'latin-ext']);

export function isWoff2(content: Buffer): boolean {
  return content.length > 48 && content.subarray(0, 4).toString('latin1') === 'wOF2';
}

async function saveFile(content: Buffer): Promise<string> {
  const file = `${randomUUID()}.woff2`;
  await fs.promises.writeFile(path.join(getFontsDir(), file), content);
  return file;
}

export async function removeFontFiles(font: InstalledFont): Promise<void> {
  for (const { file } of font.files) {
    await fs.promises.rm(path.join(getFontsDir(), path.basename(file)), { force: true });
  }
}

export async function storeUploadedFont(
  content: Buffer,
  family: string,
  weight: string,
  style: FontFace['style'],
): Promise<InstalledFont> {
  if (!isWoff2(content)) throw badRequest('Only WOFF2 font files can be uploaded');
  const file = await saveFile(content);
  return { id: randomUUID(), family, source: 'upload', files: [{ file, weight, style }] };
}

async function download(url: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  } catch {
    throw badRequest('Google Fonts cannot be reached from the server. Upload the WOFF2 file instead');
  }
  if (!response.ok) throw badRequest(`Google Fonts does not have this font or weight (${response.status})`);
  return response;
}

interface RemoteFace extends Omit<FontFace, 'file'> {
  url: string;
}

/** The `@font-face` rules of a Google Fonts stylesheet, for the stored character sets */
export function parseFontCss(css: string): RemoteFace[] {
  return [...css.matchAll(/\/\*\s*([a-z0-9-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)].flatMap(([, subset, body]) => {
    if (!SUBSETS.has(subset!)) return [];
    const property = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(body!)?.[1]?.trim();
    const url = /src:\s*url\(([^)]+)\)/.exec(body!)?.[1]?.replace(/["']/g, '');
    if (!url?.startsWith(FILE_HOST)) return [];
    return [{
      url,
      weight: property('font-weight') ?? '400',
      style: property('font-style') === 'italic' ? 'italic' as const : 'normal' as const,
      unicodeRange: property('unicode-range'),
    }];
  });
}

/** Fetch the chosen weights of a Google font once and keep the files */
export async function storeGoogleFont(family: string, weights: number[]): Promise<InstalledFont> {
  const list = [...new Set(weights)].sort((a, b) => a - b).join(';');
  const query = `family=${encodeURIComponent(family).replace(/%20/g, '+')}:wght@${list}&display=swap`;
  const faces = parseFontCss(await (await download(`${CSS_HOST}/css2?${query}`)).text());
  if (!faces.length) throw badRequest('Google Fonts sent no usable font files');

  /** A variable font has one file for several weights */
  const stored = new Map<string, FontFace>();
  const font: InstalledFont = { id: randomUUID(), family, source: 'google', files: [] };
  try {
    for (const { url, ...face } of faces) {
      const existing = stored.get(url);
      if (existing) {
        const weightsOfFile = [...existing.weight.split(' '), face.weight].map(Number);
        existing.weight = `${Math.min(...weightsOfFile)} ${Math.max(...weightsOfFile)}`;
        continue;
      }
      const content = Buffer.from(await (await download(url)).arrayBuffer());
      if (content.length > MAX_FONT_BYTES || !isWoff2(content)) throw badRequest('Google Fonts sent an unusable file');
      const entry: FontFace = { ...face, file: await saveFile(content) };
      stored.set(url, entry);
      font.files.push(entry);
    }
    return installedFontSchema.parse(font);
  } catch (error) {
    await removeFontFiles(font);
    throw error;
  }
}
