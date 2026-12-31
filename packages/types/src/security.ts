// PagePress v0.0.39 - 2026-12-31
// Content Security Policies. One definition, used by the API and by the admin dev server

/** Video providers the public site may embed. Anything else in an iframe is blocked */
export const EMBED_FRAME_SOURCES = [
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
  'https://player.vimeo.com',
  // The Map block, only after the visitor asks for it
  'https://www.openstreetmap.org',
] as const;

/**
 * The hash of the import map in the admin's index.html, which lets plugins import the admin's own React.
 * An inline import map needs it in the policy. A test compares the two
 */
export const ADMIN_IMPORT_MAP_HASH = 'sha256-+1tc3iMNBrUDLp/NV7qbtdZofv7gLYJpO6f128JFLtQ=';

/**
 * The policy for the admin and the admin API: only the own files, plus the media the builder shows.
 * `devServer` adds what Vite needs for hot reload: its inline preamble and its websocket. Never used in production
 */
export function adminContentSecurityPolicy(options: { devServer?: boolean } = {}): string {
  const scriptSrc = options.devServer ? "'self' 'unsafe-inline'" : `'self' '${ADMIN_IMPORT_MAP_HASH}'`;
  const connectSrc = options.devServer ? "'self' ws: wss:" : "'self'";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // Inline styles: the builder sets positions and colours on the elements it shows
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    "font-src 'self' data:",
    `media-src 'self' https: blob:`,
    // 'self': the builder previews templates and versions in its own frames (same origin)
    `frame-src 'self' ${EMBED_FRAME_SOURCES.join(' ')}`,
    `connect-src ${connectSrc}`,
    // The code editor runs its language services in workers, which it creates from blobs
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/**
 * The policy for the public site. Custom code is a feature, so its scripts and styles may be inline or from https.
 * Only the video providers may be embedded in frames, and nothing may be embedded as an object
 */
export function publicContentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https:",
    "style-src 'self' 'unsafe-inline' https:",
    "img-src 'self' https: data: blob:",
    "font-src 'self' https: data:",
    "media-src 'self' https: blob: data:",
    `frame-src ${EMBED_FRAME_SOURCES.join(' ')} https://challenges.cloudflare.com`,
    "connect-src 'self' https:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}
