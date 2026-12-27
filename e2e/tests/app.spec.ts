import { expect, test } from '@playwright/test';
import { openRoomForTwo } from './people.ts';

test('sign up, create a room, share it, and join through the link', async ({ browser, page }) => {
  const id = crypto.randomUUID();
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign up' }).click();
  await page.getByLabel('Name').fill('Ana');
  await page.getByLabel('Email').fill(`ana-${id}@example.com`);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign up' }).click();

  await page.getByLabel('Room name').fill('Interview practice');
  await page.getByLabel('Language').selectOption('Python');
  await page.getByRole('button', { name: 'Create room' }).click();
  await page.getByRole('button', { name: 'Share' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.getByLabel('Invite link').inputValue();

  // Ben has no account yet. After signing up he lands in the room.
  const ben = await (await browser.newContext()).newPage();
  await ben.goto(link);
  await ben.getByRole('link', { name: 'Sign up' }).click();
  await ben.getByLabel('Name').fill('Ben');
  await ben.getByLabel('Email').fill(`ben-${id}@example.com`);
  await ben.getByLabel('Password').fill('correct horse battery');
  await ben.getByRole('button', { name: 'Sign up' }).click();
  await expect(ben.getByLabel('Room name')).toHaveValue('Interview practice');
  await expect(ben.getByRole('textbox', { name: 'Document' })).toBeVisible();
});

test('log out, then fail and succeed to log in', async ({ page }) => {
  const email = `carla-${crypto.randomUUID()}@example.com`;
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Carla');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await page.getByRole('button', { name: 'Log out' }).click();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('wrong password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toHaveText('The email address or password is wrong.');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Your rooms' })).toBeVisible();
});

test('save a version, preview it and restore it', async ({ browser }) => {
  const { ana, ben } = await openRoomForTwo(browser, 'editor');
  await ana.typeAtEnd('good text');
  await ben.expectText('good text');
  await ben.page.getByRole('button', { name: 'History' }).click();
  await ben.page.getByLabel('Version name').fill('Good');
  await ben.page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(ben.page.getByRole('button', { name: /^Good/ })).toBeVisible();

  await ana.document.press('ControlOrMeta+a');
  await ana.page.keyboard.type('bad text');
  await ben.expectText('bad text');

  await ben.page.getByRole('button', { name: /^Good/ }).click();
  await expect(ben.page.getByRole('textbox', { name: 'Version preview' })).toHaveText('good text');
  await ana.expectText('bad text'); // Looking at a version changes nothing.

  await ben.page.getByRole('button', { name: 'Restore this version' }).click();
  await ana.expectText('good text');
  await expect(ben.page.getByRole('button', { name: /^Restored: Good/ })).toBeVisible();
  await expect(ben.page.getByRole('button', { name: /^Good/ })).toBeVisible();
});
