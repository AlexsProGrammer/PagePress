// A page with 500 elements stays usable. Before the new layout, on the same machine:
// open 8.6 s, select 0.3 s, typing 26 letters 4.5 s. The limits leave room for slower machines

import { expect, test } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test('selecting and typing on a page with 500 elements', async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });

  const node = (name: string, parent: string | null, props: object, nodes: string[] = []) => ({
    type: { resolvedName: name }, isCanvas: name === 'Container', props, displayName: name,
    custom: {}, hidden: false, nodes, linkedNodes: {}, parent,
  });
  const ids = Array.from({ length: 500 }, (_, i) => `t${i}`);
  const content: Record<string, object> = { ROOT: node('Container', null, {}, ids) };
  for (const [i, key] of ids.entries()) content[key] = node('Heading', 'ROOT', { text: `Item ${i}`, htmlContent: `Item ${i}`, level: 3 });
  const response = await page.request.post(`${API}/pages`, { data: { title: `perf-${Date.now()}`, contentJson: content } });
  const id: string = (await response.json()).data.page.id;

  const frames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const openStart = Date.now();
  await page.goto(`/pp-admin/pages/${id}/edit`);
  const canvas = page.locator('[data-builder-canvas]');
  await expect(canvas.locator('h3')).toHaveCount(500, { timeout: 60_000 });
  const open = Date.now() - openStart;

  const times: number[] = [];
  for (const n of [1, 3, 5, 7, 9]) {
    const start = Date.now();
    await canvas.locator('h3').nth(n).click();
    await expect(page.getByTestId('inspector').getByRole('tab', { name: 'Content' })).toBeVisible({ timeout: 30_000 });
    await frames();
    times.push(Date.now() - start);
  }
  const select = times.sort((a, b) => a - b)[2]!;

  await canvas.locator('h3').nth(2).dblclick();
  await expect(canvas.locator('.ProseMirror')).toBeFocused();
  const start = Date.now();
  await page.keyboard.type('abcdefghijklmnopqrstuvwxyz');
  await frames();
  const typing = Date.now() - start;

  console.log(`PERF open=${open}ms select(median)=${select}ms typing26=${typing}ms`);
  expect(select).toBeLessThan(1500);
  expect(typing).toBeLessThan(15_000);

  // Also with the structure open, where every element has a row
  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: 'Builder panels' }).getByRole('button', { name: 'Structure' }).click();
  const treeStart = Date.now();
  await page.getByRole('tree').getByRole('treeitem').nth(30).click();
  await frames();
  console.log(`PERF structure select=${Date.now() - treeStart}ms`);
});
