import type { Room, RoomClient, Version } from '@collab/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  createRoom,
  invite,
  openRoom,
  signUp,
  startTestServer,
  type TestBrowser,
  type TestServer,
} from './helpers.ts';

let server: TestServer;
let owner: TestBrowser;
let editor: TestBrowser;
let viewer: TestBrowser;
let stranger: TestBrowser;
let room: Room;
let versionsPath: string;
let openClients: RoomClient[] = [];

beforeAll(async () => {
  server = await startTestServer();
  [owner, editor, viewer, stranger] = await Promise.all([
    signUp(server, 'Owner'),
    signUp(server, 'Editor'),
    signUp(server, 'Viewer'),
    signUp(server, 'Stranger'),
  ]);
});

afterAll(() => server.close());

beforeEach(async () => {
  room = await createRoom(owner);
  versionsPath = `/api/rooms/${room.id}/versions`;
  await invite(owner, room.id, 'editor', editor);
  await invite(owner, room.id, 'viewer', viewer);
});

afterEach(() => {
  for (const client of openClients) {
    client.destroy();
  }
  openClients = [];
});

async function join(person: TestBrowser): Promise<RoomClient> {
  const client = openRoom(server, person, room.id);
  openClients.push(client);
  await expect.poll(() => client.state.status).toBe('online');
  return client;
}

/** Replaces the text, and waits until the server has it. */
async function write(client: RoomClient, witness: RoomClient, content: string): Promise<void> {
  client.text.delete(0, client.text.length);
  client.text.insert(0, content);
  await expect.poll(() => witness.text.toString()).toBe(content);
}

async function listVersions(): Promise<Version[]> {
  return (await viewer.send('GET', versionsPath)).json();
}

async function readContent(version: Version | undefined): Promise<string> {
  return (await viewer.send('GET', `${versionsPath}/${version?.id}`)).json().content;
}

describe('named versions', () => {
  test('keep the text as it is now, with the name and the author', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    await write(a, b, 'first draft');
    expect((await editor.send('POST', versionsPath, { name: 'Draft' })).statusCode).toBe(204);
    await write(a, b, 'something else');

    const [version] = await listVersions();
    expect(version).toMatchObject({ kind: 'named', name: 'Draft', authorName: 'Editor' });
    expect(await readContent(version)).toBe('first draft');
  });

  test('an open history list hears about a new version', async () => {
    const v = await join(viewer);
    expect(v.state.room?.latestVersionId).toBeNull();
    await owner.send('POST', versionsPath, { name: 'Empty' });
    await expect.poll(() => v.state.room?.latestVersionId).not.toBeNull();
  });
});

describe('restoring', () => {
  test('brings the old text back for everybody and adds to the history', async () => {
    const [a, b, v] = await Promise.all([join(owner), join(editor), join(viewer)]);
    await write(a, b, 'version one');
    await owner.send('POST', versionsPath, { name: 'One' });
    await write(a, b, 'version two, never saved by hand');

    const before = await listVersions();
    const one = before.find((version) => version.name === 'One');
    const response = await editor.send('POST', `${versionsPath}/${one?.id}/restore`);
    expect(response.statusCode).toBe(204);
    for (const client of [a, b, v]) {
      await expect.poll(() => client.text.toString()).toBe('version one');
    }

    // The old entries are all still there, and there are two new ones: the text from
    // just before the restore, and the restore itself.
    const after = await listVersions();
    expect(after.slice(2)).toEqual(before);
    expect(after[0]).toMatchObject({
      kind: 'restore',
      restoredFrom: one?.id,
      authorName: 'Editor',
    });
    expect(after[1]?.kind).toBe('auto');
    expect(await readContent(after[1])).toBe('version two, never saved by hand');
  });

  test('works when nobody has the room open', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    await write(a, b, 'good');
    await owner.send('POST', versionsPath, { name: 'Good' });
    await write(a, b, 'bad');
    a.disconnect();
    b.disconnect();

    const good = (await listVersions()).find((version) => version.name === 'Good');
    await owner.send('POST', `${versionsPath}/${good?.id}/restore`);
    const late = await join(viewer);
    expect(late.text.toString()).toBe('good');
  });

  test('loses nothing that somebody types during the restore', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    await write(a, b, 'start');
    await owner.send('POST', versionsPath, { name: 'Start' });
    const [start] = await listVersions();

    const typed: string[] = [];
    let isTyping = true;
    const typing = (async () => {
      while (isTyping) {
        const character = String.fromCodePoint(0x4e00 + typed.length);
        typed.push(character);
        b.text.insert(b.text.length, character);
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    })();
    await new Promise((resolve) => setTimeout(resolve, 30));
    await owner.send('POST', `${versionsPath}/${start?.id}/restore`);
    await new Promise((resolve) => setTimeout(resolve, 30));
    isTyping = false;
    await typing;
    await expect.poll(() => a.text.toString()).toBe(b.text.toString());

    const contents = await Promise.all((await listVersions()).map(readContent));
    const everything = contents.join('') + a.text.toString();
    expect(typed.length).toBeGreaterThan(10);
    expect(typed.filter((character) => !everything.includes(character))).toEqual([]);
  });
});

describe('automatic versions', () => {
  test('one is saved when the last person leaves, but not without changes', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    await write(a, b, 'work of the day');
    a.disconnect();
    b.disconnect();
    await expect.poll(async () => (await listVersions()).map(({ kind }) => kind)).toEqual(['auto']);

    const c = await join(owner);
    c.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await listVersions()).toHaveLength(1);
  });

  test('one is saved during a long session once 5 minutes have passed', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    await write(a, b, 'minute one');
    await new Promise((resolve) => setTimeout(resolve, 2200)); // The saver waits 2 seconds.
    expect(await listVersions()).toEqual([]);

    await server.database.query(
      `UPDATE rooms SET created_at = now() - interval '6 minutes' WHERE id = $1`,
      [room.id],
    );
    await write(a, b, 'minute six');
    await expect.poll(async () => (await listVersions()).length, { timeout: 4000 }).toBe(1);
    expect(await readContent((await listVersions())[0])).toBe('minute six');
  });

  test('a character that PostgreSQL cannot store does not stop them', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    await write(a, b, 'zero\0byte');
    a.disconnect();
    b.disconnect();
    await expect.poll(async () => (await listVersions()).length).toBe(1);
    expect(await readContent((await listVersions())[0])).toBe('zerobyte');
  });
});

describe('who may do what', () => {
  test('viewers can look but not save or restore, and strangers see nothing', async () => {
    await owner.send('POST', versionsPath, { name: 'Mine' });
    const [version] = await listVersions();
    const paths = {
      list: ['GET', versionsPath, undefined],
      preview: ['GET', `${versionsPath}/${version?.id}`, undefined],
      save: ['POST', versionsPath, { name: 'X' }],
      restore: ['POST', `${versionsPath}/${version?.id}/restore`, undefined],
    } as const;
    const codes = async (person: TestBrowser) => {
      const result: Record<string, number> = {};
      for (const [action, [method, path, body]] of Object.entries(paths)) {
        result[action] = (await person.send(method, path, body)).statusCode;
      }
      return result;
    };
    expect(await codes(viewer)).toEqual({ list: 200, preview: 200, save: 403, restore: 403 });
    expect(await codes(stranger)).toEqual({ list: 404, preview: 404, save: 404, restore: 404 });
  });

  test('a version cannot be read through another room', async () => {
    await owner.send('POST', versionsPath, { name: 'Secret' });
    const [version] = await listVersions();
    const other = await createRoom(stranger);
    const response = await stranger.send('GET', `/api/rooms/${other.id}/versions/${version?.id}`);
    expect(response.statusCode).toBe(404);
  });
});

test.each([
  ['delete', 'DELETE FROM versions'],
  ['change', "UPDATE versions SET content = 'x'"],
])('the database refuses to %s a version', async (_action, sql) => {
  await owner.send('POST', versionsPath, { name: 'Permanent' });
  await expect(server.database.query(sql)).rejects.toThrow(/cannot be changed or deleted/);
});
