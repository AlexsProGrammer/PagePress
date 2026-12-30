// PagePress v0.0.23 - 2026-12-30
// Reads the type of an uploaded file from its first bytes, not from what the browser says

export interface FileType {
  mime: string;
  /** The stored file gets this extension, which decides the type it is served as */
  ext: string;
}

function ascii(data: Buffer, start: number, end: number): string {
  return data.subarray(start, end).toString('latin1');
}

function startsWith(data: Buffer, ...bytes: number[]): boolean {
  return bytes.every((byte, index) => data[index] === byte);
}

/** Text whose first element, after XML declarations and comments, is <svg> */
function isSvg(data: Buffer): boolean {
  let rest = data.subarray(0, 64 * 1024).toString('utf8').replace(/^\uFEFF/, '');
  for (;;) {
    rest = rest.trimStart();
    const end = rest.startsWith('<?') ? '?>'
      : rest.startsWith('<!--') ? '-->'
      : /^<!DOCTYPE/i.test(rest) ? (/^<!DOCTYPE[^>[]*\[/i.test(rest) ? ']>' : '>')
      : null;
    if (!end) return /^<svg[\s/>]/.test(rest);
    const at = rest.indexOf(end);
    if (at === -1) return false;
    rest = rest.slice(at + end.length);
  }
}

export function detectFileType(data: Buffer): FileType | null {
  if (startsWith(data, 0xff, 0xd8, 0xff)) return { mime: 'image/jpeg', ext: '.jpg' };
  if (startsWith(data, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: 'image/png', ext: '.png' };
  if (ascii(data, 0, 6) === 'GIF87a' || ascii(data, 0, 6) === 'GIF89a') return { mime: 'image/gif', ext: '.gif' };
  if (ascii(data, 0, 4) === 'RIFF') {
    if (ascii(data, 8, 12) === 'WEBP') return { mime: 'image/webp', ext: '.webp' };
    if (ascii(data, 8, 12) === 'WAVE') return { mime: 'audio/wav', ext: '.wav' };
  }
  if (ascii(data, 0, 5) === '%PDF-') return { mime: 'application/pdf', ext: '.pdf' };
  if (ascii(data, 4, 8) === 'ftyp') return { mime: 'video/mp4', ext: '.mp4' };
  if (startsWith(data, 0x1a, 0x45, 0xdf, 0xa3)) return { mime: 'video/webm', ext: '.webm' };
  // MP3: an ID3 tag, or directly an MPEG layer III frame header
  if (ascii(data, 0, 3) === 'ID3' || (data[0] === 0xff && ((data[1] ?? 0) & 0xe6) === 0xe2)) {
    return { mime: 'audio/mpeg', ext: '.mp3' };
  }
  if (isSvg(data)) return { mime: 'image/svg+xml', ext: '.svg' };
  return null;
}
