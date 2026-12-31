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

/** The address as a URL, refused at once when it names a private address */
function publicUrl(address: string): URL {
  const url = new URL(address);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('A webhook address starts with http or https');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivateAddress(host)) throw refused();
  return url;
}

/**
 * Whether an address may be used, asked when it is saved. The check that protects the server is the one
 * at the moment of connecting, as a name can point elsewhere later
 */
export async function assertPublicAddress(address: string): Promise<void> {
  const url = publicUrl(address);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return;
  await new Promise<void>((resolve, reject) => {
    // A name that does not resolve now is allowed: it is checked again before anything is sent
    safeLookup(host, { all: true }, (error) => (error && error.message === refused().message ? reject(error) : resolve()));
  });
}

/** Send a body and give back the status. A redirect is not followed: it could lead anywhere */
export async function send(address: string, data: string, headers: Record<string, string>): Promise<number> {
  const url = publicUrl(address);
  return new Promise<number>((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST',
      lookup: safeLookup,
      // A connection of its own, so that every one goes through the check of the address
      agent: false,
      timeout: 10_000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), 'User-Agent': 'PagePress', ...headers },
    }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.on('timeout', () => request.destroy(new Error('The webhook did not answer in time')));
    request.on('error', reject);
    request.end(data);
  });
}

export async function postJson(address: string, body: unknown): Promise<void> {
  const status = await send(address, JSON.stringify(body), {});
  if (status < 200 || status >= 300) throw new Error(`The webhook answered with status ${status}`);
}

const REDIRECTS = 3;

/** Fetch a file from a public address. Every redirect is checked like the first address */
export async function download(address: string, maxBytes: number, redirects = REDIRECTS): Promise<Buffer> {
  const url = publicUrl(address);
  return new Promise<Buffer>((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      lookup: safeLookup, agent: false, timeout: 15_000, headers: { 'User-Agent': 'PagePress' },
    }, (response) => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (status >= 300 && status < 400 && location) {
        response.resume();
        if (redirects === 0) return reject(new Error('Too many redirects'));
        return void Promise.resolve().then(() => download(new URL(location, url).href, maxBytes, redirects - 1)).then(resolve, reject);
      }
      if (status !== 200) {
        response.resume();
        return reject(new Error(`The server answered with status ${status}`));
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) request.destroy(new Error('The file is too large'));
        else chunks.push(chunk);
      });
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', reject);
    });
    // A server that sends slowly for ever is cut off too
    const limit = setTimeout(() => request.destroy(new Error('The download took too long')), 60_000);
    request.on('close', () => clearTimeout(limit));
    request.on('timeout', () => request.destroy(new Error('The server did not answer in time')));
    request.on('error', reject);
  });
}

/** Replaced in tests */
export const webhooks = { post: postJson, send };
