// The example app of visitor accounts: customers create support tickets, staff answer them in the admin

import { expect, test, type Browser, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const SITE = 'http://localhost:3100';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };
const PASSWORD = 'Customer-Password-1';

type Json = Record<string, unknown>;

const node = (type: string, props: Json, parent: string | null, nodes: string[] = []): Json => ({
  type: { resolvedName: type }, props, parent, nodes, linkedNodes: {},
  isCanvas: type === 'Container', displayName: type, custom: {}, hidden: false,
});

async function admin(page: Page) {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  expect((await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } })).ok()).toBe(true);
}

/** The newest link that was mailed to the address. Nothing leaves the machine, the email is captured */
async function mailedLink(page: Page, to: string): Promise<string> {
  let link = '';
  await expect(async () => {
    const { data } = await (await page.request.get(`${API}/email/log`)).json();
    const sent = (data.entries as Array<{ id: string; recipient: string }>).find((one) => one.recipient === to);
    const full = await (await page.request.get(`${API}/email/log/${sent!.id}`)).json();
    link = /\/pp-account\/confirm\?token=[0-9a-f]+/.exec(full.data.text)![0];
  }).toPass({ timeout: 30_000 });
  return link;
}

async function customer(admin: Page, browser: Browser, name: string): Promise<Page> {
  const email = `${name.toLowerCase()}@example.test`;
  const view = await (await browser.newContext()).newPage();
  await view.goto(`${SITE}/pp-account/register`);
  await view.getByLabel('Name').fill(name);
  await view.getByLabel('Email').fill(email);
  await view.getByLabel('Password').fill(PASSWORD);
  await view.getByRole('button', { name: 'Create account' }).click();
  await expect(view.getByRole('status')).toContainText('Check your email');
  await view.goto(`${SITE}${await mailedLink(admin, email)}`);
  await view.getByRole('button', { name: 'Confirm' }).click();
  await expect(view.getByRole('status')).toContainText('confirmed');
  await view.getByLabel('Email').fill(email);
  await view.getByLabel('Password').fill(PASSWORD);
  await view.getByRole('button', { name: 'Log in' }).click();
  await view.waitForURL((url) => !url.pathname.includes('login'));
  return view;
}

test('customers create support tickets, staff answer them', async ({ page, browser }) => {
  await admin(page);
  await page.request.put(`${API}/members/settings`, {
    data: { registration: 'open', loginPath: '/pp-account/login', afterLoginPath: '/support', profileFields: [] },
  });
  const type = await page.request.post(`${API}/content-types`, {
    data: {
      slug: 'support', name: 'Support ticket',
      fields: [
        { id: 's1', key: 'message', type: 'longtext', label: 'Your question', required: true },
        { id: 's2', key: 'answer', type: 'longtext', label: 'Our answer' },
      ],
      settings: {
        public: false,
        access: {
          read: { who: 'owner' }, create: { who: 'members' }, update: { who: 'nobody' }, delete: { who: 'nobody' },
          writable: ['title', 'message'], publish: true, limitPerHour: 20,
        },
      },
    },
  });
  expect(type.ok(), await type.text()).toBe(true);
  const made = await page.request.post(`${API}/pages`, {
    data: {
      title: 'Support', slug: 'support', published: true,
      contentJson: {
        ROOT: node('Container', {}, null, ['form', 'table']),
        form: node('EntryForm', { type: 'support', mode: 'create', buttonLabel: 'Send question' }, 'ROOT'),
        table: node('DataTable', { type: 'support', columns: 'title,message,answer', mine: true, search: false, limit: 20, linkPath: '' }, 'ROOT'),
      },
    },
  });
  expect(made.ok(), await made.text()).toBe(true);

  const ada = await customer(page, browser, 'Ada');
  await ada.goto(`${SITE}/support`);
  await ada.getByLabel('Title').fill('The engine stops');
  await ada.getByLabel('Your question').fill('It stops after one minute.');
  await ada.getByRole('button', { name: 'Send question' }).click();
  await expect(ada.getByRole('cell', { name: 'The engine stops' })).toBeVisible();

  // Another customer sees nothing of it
  const eve = await customer(page, browser, 'Eve');
  await eve.goto(`${SITE}/support`);
  await expect(eve.getByText('Nothing was found.')).toBeVisible();
  await expect(eve.getByText('The engine stops')).toBeHidden();
  // And the admin is not theirs
  expect((await eve.request.get(`${SITE}${API}/members`)).status()).toBe(401);

  // Staff answer in the admin
  await page.goto('/pp-admin/content/support');
  await page.getByRole('link', { name: 'The engine stops' }).click();
  await page.getByLabel('Our answer').fill('Please oil it.');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();
  await expect(async () => {
    await ada.goto(`${SITE}/support`);
    await expect(ada.getByRole('cell', { name: 'Please oil it.' })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });

  await page.goto('/pp-admin/members');
  await expect(page.getByRole('row', { name: /ada@example.test/ })).toContainText('Active');
  await ada.context().close();
  await eve.context().close();
});
