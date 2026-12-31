// PagePress v0.0.36 - 2026-12-30
// Public addresses: which first parts of a path belong to PagePress, and what a page address may look like.
// The API and the admin both read it, so the rules are the same on both sides

/** The first part of an address that the server keeps for itself. A page cannot take it */
export const RESERVED_ADDRESS_SEGMENTS = ['api', 'fonts', 'pp-account', 'pp-admin', 'pp-files', 'pp-forms', 'pp-scripts', 'pp-starter', 'robots.txt', 'sitemap.xml', 'uploads'] as const;

/** One part of an address: lower case letters, numbers and single hyphens */
export const ADDRESS_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The base path of posts, such as /blog or /news/articles */
export const BLOG_BASE_PATH = /^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;

/** True when the first part of the path is one the server keeps for itself */
export function isReservedAddress(path: string): boolean {
  const [first] = path.split('/').filter(Boolean);
  return first !== undefined && (RESERVED_ADDRESS_SEGMENTS as readonly string[]).includes(first);
}
