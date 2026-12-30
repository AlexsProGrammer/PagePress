// PagePress v0.0.40 - 2026-12-31
// The requests of docker-smoke.sh: `setup` creates content, `verify` checks that it is still there

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const [mode, base, stateFile] = process.argv.slice(2);
const api = `${base}/pp-admin/api`;
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const USER = { username: 'smoke', email: 'smoke@example.test', password: 'Smoke-Password-1' };
const TEXT = 'Published by the smoke test';
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function request(url, options = {}, status = 200) {
  const response = await fetch(url, options);
  assert.equal(response.status, status, `${options.method ?? 'GET'} ${url}: ${response.status} ${await response.clone().text()}`);
  return response;
}

const json = (body, cookie) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify(body),
});
// The cookie is for HTTPS only, so it is passed on by hand
const cookieOf = (response) => response.headers.getSetCookie()[0].split(';')[0];

/** The admin and its files come from the same server, also on a reload of one of its screens */
async function checkAdmin() {
  const html = await (await request(`${base}/pp-admin/pages`)).text();
  const script = /src="(\/pp-admin\/assets\/[^"]+\.js)"/.exec(html)?.[1];
  assert.ok(script, 'The admin page names no script');
  const asset = await request(`${base}${script}`);
  assert.match(asset.headers.get('content-type'), /javascript/);
  assert.match(asset.headers.get('cache-control'), /immutable/);
  await request(`${base}/pp-admin/assets/missing.js`, {}, 404);
  await request(`${api}/missing`, {}, 404);
}

async function checkContent(state) {
  assert.match(await (await request(`${base}${state.path}`)).text(), new RegExp(TEXT));
  const file = await request(`${base}${state.upload}`);
  assert.ok((await file.arrayBuffer()).byteLength > 0);
  const login = await request(`${api}/auth/login`, json({ identifier: USER.username, password: USER.password }));
  const health = await (await request(`${api}/health`, { headers: { Cookie: cookieOf(login) } })).json();
  assert.equal(health.data.version, version);
}

await checkAdmin();

if (mode === 'setup') {
  const register = await request(`${api}/auth/register`, json({ ...USER, setupToken: process.env.SETUP_TOKEN }), 201);
  const cookie = cookieOf(register);

  const node = (name, props, parent, nodes) => ({
    type: { resolvedName: name }, props, parent, nodes, linkedNodes: {},
    isCanvas: name === 'Container', displayName: name, custom: {}, hidden: false,
  });
  const contentJson = {
    ROOT: node('Container', {}, null, ['text']),
    text: node('Text', { text: TEXT }, 'ROOT', []),
  };
  const created = await (await request(`${api}/pages`, json({ title: 'Smoke', contentJson, published: true }, cookie), 201)).json();

  const form = new FormData();
  form.append('file', new Blob([PIXEL], { type: 'image/png' }), 'pixel.png');
  const uploaded = await (await request(`${api}/media`, { method: 'POST', headers: { Cookie: cookie }, body: form }, 201)).json();
  const upload = JSON.stringify(uploaded).match(/\/uploads\/[^"]+/)?.[0];
  assert.ok(upload, `No address in ${JSON.stringify(uploaded)}`);

  const state = { path: created.data.page.path, upload };
  writeFileSync(stateFile, JSON.stringify(state));
  await checkContent(state);
} else {
  await checkContent(JSON.parse(readFileSync(stateFile, 'utf8')));
}
console.log(`${mode}: ok`);
