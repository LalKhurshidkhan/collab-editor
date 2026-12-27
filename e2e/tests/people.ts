import type { InviteRole, Room } from '@collab/shared';
import { type Browser, expect, type Locator, type Page } from '@playwright/test';

const PASSWORD = 'correct horse battery';

/** A person with their own browser window: separate cookies, separate connection. */
export class Person {
  readonly page: Page;
  readonly name: string;

  private constructor(page: Page, name: string) {
    this.page = page;
    this.name = name;
  }

  /** Creates an account through the API, because only one test is about the sign-up page. */
  static async signUp(browser: Browser, name: string): Promise<Person> {
    const context = await browser.newContext();
    const person = new Person(await context.newPage(), name);
    await person.send('/api/signup', {
      email: `${name.toLowerCase()}-${crypto.randomUUID()}@example.com`,
      displayName: name,
      password: PASSWORD,
    });
    return person;
  }

  get document(): Locator {
    return this.page.getByRole('textbox', { name: 'Document' });
  }

  async createRoom(title: string): Promise<Room> {
    return this.send('/api/rooms', { title, language: 'javascript' });
  }

  async createInviteLink(roomId: string, role: InviteRole): Promise<string> {
    const { token } = await this.send(`/api/rooms/${roomId}/invites`, { role });
    return `/join#${token}`;
  }

  /** Opens a room or an invite link and waits for the editor. */
  async open(address: string): Promise<void> {
    await this.page.goto(address);
    await expect(this.document).toBeVisible();
  }

  async typeAtEnd(text: string): Promise<void> {
    await this.document.click();
    await this.page.keyboard.press('ControlOrMeta+End');
    await this.page.keyboard.type(text);
  }

  async expectText(text: string): Promise<void> {
    await expect.poll(() => this.readText()).toBe(text);
  }

  /** The text of the document, without the name labels that sit on other people's cursors. */
  readText(): Promise<string> {
    return this.document.evaluate((editor) => {
      const copy = editor.cloneNode(true) as HTMLElement;
      for (const cursor of copy.querySelectorAll('.cm-ySelectionCaret')) {
        cursor.remove();
      }
      return [...copy.querySelectorAll('.cm-line')].map((line) => line.textContent).join('\n');
    });
  }

  private async send(path: string, body: object) {
    const response = await this.page.request.post(path, {
      data: body,
      headers: { origin: 'http://localhost:3200' },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
}

/** Two people in one room: Ana owns it, and Ben joins with the given role. */
export async function openRoomForTwo(browser: Browser, role: InviteRole) {
  const [ana, ben] = await Promise.all([
    Person.signUp(browser, 'Ana'),
    Person.signUp(browser, 'Ben'),
  ]);
  const room = await ana.createRoom('Shared notes');
  const link = await ana.createInviteLink(room.id, role);
  await Promise.all([ana.open(`/rooms/${room.id}`), ben.open(link)]);
  return { ana, ben, room };
}
