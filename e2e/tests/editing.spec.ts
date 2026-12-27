import { expect, test } from '@playwright/test';
import { openRoomForTwo, Person } from './people.ts';

test('two people see each other’s typing, name and cursor', async ({ browser }) => {
  const { ana, ben } = await openRoomForTwo(browser, 'editor');

  await ana.typeAtEnd('Hello from Ana.');
  await ben.expectText('Hello from Ana.');
  await ben.typeAtEnd(' Hello from Ben.');
  await ana.expectText('Hello from Ana. Hello from Ben.');

  for (const [person, other] of [
    [ana, 'Ben'],
    [ben, 'Ana'],
  ] as const) {
    const people = person.page.getByRole('list', { name: 'People in this room' });
    await expect(people.getByText(other)).toBeVisible();
    await expect(person.document.locator('.cm-ySelectionInfo')).toHaveText(other);
  }
});

test('typing at the same moment loses nothing', async ({ browser }) => {
  const { ana, ben } = await openRoomForTwo(browser, 'editor');
  await Promise.all([ana.typeAtEnd('a'.repeat(60)), ben.typeAtEnd('b'.repeat(60))]);

  await expect.poll(async () => (await ana.readText()).length).toBe(120);
  const text = await ana.readText();
  await ben.expectText(text);
  expect([...text].sort().join('')).toBe('a'.repeat(60) + 'b'.repeat(60));
});

test('a person who loses the connection keeps typing, and it merges later', async ({ browser }) => {
  const { ana, ben } = await openRoomForTwo(browser, 'editor');
  await ana.typeAtEnd('start');
  await ben.expectText('start');

  await ben.page.context().setOffline(true);
  await expect(ben.page.getByText('You are offline')).toBeVisible();
  await ben.typeAtEnd(' BEN-OFFLINE');
  await ana.document.press('ControlOrMeta+Home');
  await ana.page.keyboard.type('ANA-ONLINE ');
  await expect(ben.page.getByText('will be sent when you are back')).toBeVisible();
  await ana.expectText('ANA-ONLINE start');

  await ben.page.context().setOffline(false);
  await ana.expectText('ANA-ONLINE start BEN-OFFLINE');
  await ben.expectText('ANA-ONLINE start BEN-OFFLINE');
  await expect(ben.page.getByText('You are offline')).toBeHidden();
});

test('undo takes back only your own typing', async ({ browser }) => {
  const { ana, ben } = await openRoomForTwo(browser, 'editor');
  await ana.typeAtEnd('ana ');
  await ben.expectText('ana ');
  await ben.typeAtEnd('ben');
  await ana.expectText('ana ben');
  await ana.document.press('ControlOrMeta+z');
  await ben.expectText('ben');
});

test('a viewer can read but not type', async ({ browser }) => {
  const { ana, ben } = await openRoomForTwo(browser, 'viewer');
  await ana.typeAtEnd('Only Ana writes here.');
  await ben.expectText('Only Ana writes here.');

  await ben.typeAtEnd('Ben tries');
  await expect(ben.page.getByText('View only')).toBeVisible();
  await ana.typeAtEnd(' Still only Ana.');
  await ben.expectText('Only Ana writes here. Still only Ana.');
  await ana.expectText('Only Ana writes here. Still only Ana.');
});

test('a stranger cannot open the room', async ({ browser }) => {
  const { room } = await openRoomForTwo(browser, 'editor');
  const eve = await Person.signUp(browser, 'Eve');
  await eve.page.goto(`/rooms/${room.id}`);
  await expect(eve.page.getByRole('heading', { name: 'You cannot open this room' })).toBeVisible();
  await expect(eve.document).toBeHidden();
});
