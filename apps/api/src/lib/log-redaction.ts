// PagePress v0.0.38 - 2026-12-30
// What the server never writes to its logs: cookies, passwords and the tokens that are part of an address

/** Fields that pino replaces with `[redacted]`, wherever they appear in a logged object */
export const LOG_REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.setupToken',
  '*.inviteToken',
  '*.token',
  '*.cookie',
];

/** An address as it may be logged: the token of an invite link and token query values are hidden */
export function maskSecrets(url: string): string {
  return url
    // Invite checks, and the download links of plugins
    .replace(/(\/(?:validate|downloads)\/)[^/?#]+/, '$1[redacted]')
    .replace(/([?&](?:token|setupToken|inviteToken|invite|code)=)[^&#]*/gi, '$1[redacted]');
}
