// Sending a message to a webhook. The address is written by whoever edits the page, so it may not
// reach the server itself or the network around it

import { lookup } from 'dns';
import { BlockList, isIP, type LookupFunction } from 'net';
import http from 'http';
import https from 'https';

const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) PRIVATE.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2002::', 16]] as const) {
  PRIVATE.addSubnet(net, prefix, 'ipv6');
}

/** IPv4 addresses written as IPv6 are checked as IPv4 by BlockList itself */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  return family === 0 || PRIVATE.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

const refused = () => new Error('This webhook address points into a private network');

/** Looks the name up once and connects to what was checked */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 4);
    if (addresses.some(({ address }) => isPrivateAddress(address))) return callback(refused(), '', 4);
    if (options.all) return (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export async function postJson(address: string, body: unknown): Promise<void> {
  const url = new URL(address);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('A webhook address starts with http or https');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivateAddress(host)) throw refused();
  const data = JSON.stringify(body);

  await new Promise<void>((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST',
      lookup: safeLookup,
      timeout: 10_000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), 'User-Agent': 'PagePress' },
    }, (response) => {
      response.resume();
      // A redirect is not followed: it could lead anywhere
      const status = response.statusCode ?? 0;
      if (status >= 200 && status < 300) resolve();
      else reject(new Error(`The webhook answered with status ${status}`));
    });
    request.on('timeout', () => request.destroy(new Error('The webhook did not answer in time')));
    request.on('error', reject);
    request.end(data);
  });
}

/** Replaced in tests */
export const webhooks = { post: postJson };
