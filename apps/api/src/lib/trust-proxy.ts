// PagePress v0.0.39 - 2026-12-31
// Reads TRUST_PROXY: which proxies may tell the server the visitor's address (X-Forwarded-For)

import { isIP } from 'net';

/** What Fastify takes as trustProxy */
export type TrustProxy = boolean | number | string[];

/** Names that proxy-addr understands for private and local networks */
const KEYWORDS = ['loopback', 'linklocal', 'uniquelocal'];

/**
 * Parse the value of TRUST_PROXY:
 * - empty or `false`: no proxy is trusted, the address is the one that connected
 * - `true`: every address is trusted. Anyone can then fake their address, so use it only when nothing else can reach the server
 * - a number: the server sits behind this many proxies
 * - a list of addresses, networks (`10.0.0.0/8`) or the keywords `loopback`, `linklocal` and `uniquelocal`
 *
 * Throws an Error with a message that says what is wrong.
 */
export function parseTrustProxy(raw: string | undefined): TrustProxy {
  const value = (raw ?? '').trim();
  if (value === '' || value === 'false') return false;
  if (value === 'true') return true;

  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops < 1) throw new Error('TRUST_PROXY=0 trusts no proxy. Use false instead');
    return hops;
  }

  const entries = value.split(',').map((entry) => entry.trim());
  for (const entry of entries) {
    if (entry === '' || !isValidTrustEntry(entry)) {
      throw new Error(
        `TRUST_PROXY "${entry}" is not valid. Use true, false, a number of proxies, or a list of addresses like 10.0.0.1,172.16.0.0/12`,
      );
    }
  }
  return entries;
}

/** An address, a network in CIDR form, or one of the keywords */
function isValidTrustEntry(entry: string): boolean {
  if (KEYWORDS.includes(entry)) return true;
  if (isIP(entry) !== 0) return true;

  const [address, prefix, ...rest] = entry.split('/');
  if (!address || prefix === undefined || rest.length > 0 || !/^\d+$/.test(prefix)) return false;
  const family = isIP(address);
  if (family === 0) return false;
  const maxPrefix = family === 4 ? 32 : 128;
  return Number(prefix) <= maxPrefix;
}

/**
 * Turn the parsed value into what Fastify 5.12 takes. Fastify no longer accepts a hop count:
 * a number makes it trust no address at all, so X-Forwarded-For would be ignored behind a proxy.
 * A hop count n trusts the first n addresses, the same rule as proxy-addr
 */
export function toFastifyTrustProxy(value: TrustProxy): boolean | string[] | ((address: string, hop: number) => boolean) {
  if (typeof value === 'number') {
    return (_address: string, hop: number) => hop < value;
  }
  return value;
}
