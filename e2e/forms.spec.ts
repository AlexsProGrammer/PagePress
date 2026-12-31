// Forms in a real browser: built from blocks, sent with and without JavaScript, and read in the admin

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const SITE = 'http://localhost:3100';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

type Json = Record<string, unknown>;

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
});

const node = (type: string, props: Json, parent: string | null, nodes: string[] = []): Json => ({
  type: { resolvedName: type }, props, parent, nodes, linkedNodes: {},
  isCanvas: ['Container', 'Form', 'FormStep'].includes(type), displayName: type, custom: {}, hidden: false,
});

const content = {
  ROOT: node('Container', {}, null, ['form']),
  form: node('Form', { formName: 'E2E contact', successMessage: 'Got it, thank you.' }, 'ROOT', ['one', 'two']),
  one: node('FormStep', { title: 'You' }, 'form', ['name', 'email', 'topic', 'other']),
  two: node('FormStep', { title: 'Your message' }, 'form', ['message', 'consent', 'send']),
  name: node('FormText', { name: 'name', label: 'Name', required: true, width: '50%' }, 'one'),
  email: node('FormEmail', { name: 'email', label: 'Email', required: true, width: '50%' }, 'one'),
  topic: node('FormSelect', { name: 'topic', label: 'Topic', options: ['Sales', 'Other'] }, 'one'),
  other: node('FormText', { name: 'other', label: 'Which topic', required: true, showField: 'topic', showValue: 'Other' }, 'one'),
  message: node('FormTextarea', { name: 'message', label: 'Message', required: true }, 'two'),
  consent: node('FormConsent', { name: 'consent', label: 'I agree' }, 'two'),
  send: node('FormSubmit', { buttonLabel: 'Send message' }, 'two'),
};

async function contactPage(page: Page) {
  // The second test finds it there already
  await page.request.post(`${API}/pages`, { data: { title: 'E2E form', slug: 'e2e-form', published: true, contentJson: content } });
}

test('a form is sent with JavaScript, in steps, with conditions and errors at the fields', async ({ page }) => {
  await contactPage(page);
  await page.goto(`${SITE}/e2e-form`);

  await expect(page.getByRole('progressbar', { name: 'Progress' })).toBeVisible();
  await expect(page.getByLabel('Message')).toBeHidden();
  await expect(page.getByLabel('Which topic')).toBeHidden();
  await page.getByRole('button', { name: 'Next' }).click();
  // The first field that is missing has the focus and its error
  await expect(page.getByLabel('Name')).toBeFocused();
  await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');

  await page.getByLabel('Name').fill('Ada');
  await page.getByLabel('Email').fill('ada@example.test');
  await page.getByLabel('Topic', { exact: true }).selectOption('Other');
  await expect(page.getByLabel('Which topic')).toBeVisible();
  await page.getByLabel('Which topic').fill('Engines');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Message').fill('Hello from the browser');
  await page.getByLabel('I agree').check();
  // Faster than a person, and it would be spam
  await page.waitForTimeout(3500);

  const { violations } = await new AxeBuilder({ page }).include('form')
    // The button has the theme's colour, which the owner of the site chooses
    .disableRules(['color-contrast']).analyze();
  expect(violations.filter((one) => one.impact === 'serious' || one.impact === 'critical')).toEqual([]);

  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('status')).toHaveText('Got it, thank you.');
  expect(page.url()).toBe(`${SITE}/e2e-form`);

  await page.goto('/pp-admin/forms');
  await page.getByRole('button', { name: /E2E contact/ }).click();
  await page.getByRole('button', { name: /Hello from the browser/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Engines')).toBeVisible();
  await expect(dialog.getByText('ada@example.test')).toBeVisible();
});

test('the same form works without JavaScript', async ({ page, browser }) => {
  await contactPage(page);
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const bare = await plain.newPage();
  await bare.goto(`${SITE}/e2e-form`);

  // Both steps are there
  await bare.getByLabel('Name').fill('Grace');
  await bare.getByLabel('Email').fill('grace@example.test');
  await bare.getByLabel('Topic', { exact: true }).selectOption('Other');
  await bare.getByLabel('Message').fill('Sent without scripts');
  await bare.getByLabel('I agree').check();
  await bare.waitForTimeout(3500);
  // The dependent field is required by the server, which shows the form again
  await bare.getByRole('button', { name: 'Send message' }).click();
  await expect(bare.getByText('Fill in this field')).toBeVisible();
  await expect(bare.getByLabel('Which topic')).toBeFocused();
  await expect(bare.getByLabel('Name')).toHaveValue('Grace');

  await bare.getByLabel('Which topic').fill('Compilers');
  await bare.getByLabel('I agree').check();
  await bare.waitForTimeout(3500);
  await bare.getByRole('button', { name: 'Send message' }).click();
  await expect(bare.getByRole('status')).toHaveText('Got it, thank you.');
  await plain.close();

  await page.goto('/pp-admin/forms');
  await page.getByRole('button', { name: /E2E contact/ }).click();
  await expect(page.getByRole('button', { name: /Sent without scripts/ })).toBeVisible();
});

test('a form is added in the builder', async ({ page }) => {
  const made = await (await page.request.post(`${API}/pages`, { data: { title: 'Build a form', slug: 'build-form' } })).json();
  await page.goto(`/pp-admin/pages/${made.data.page.id}/edit`);
  await page.getByPlaceholder(/search/i).first().fill('form');
  await page.getByRole('button', { name: 'Form', exact: true }).click();
  await expect(page.locator('form.pp-form')).toBeVisible();
});
