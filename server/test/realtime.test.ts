import {
  CloseCode,
  encodeAwareness,
  encodeSyncStep2,
  encodeUpdate,
  MAX_MESSAGE_BYTES,
  type PresenceState,
  type Room,
  type RoomClient,
} from '@collab/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { WebSocket } from 'ws';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  createRoom,
  invite,
  openRoom,
  openSocket,
  signUp,
  startTestServer,
  TEST_ORIGIN,
  type TestBrowser,
  type TestServer,
} from './helpers.ts';

let server: TestServer;
let owner: TestBrowser;
let editor: TestBrowser;
let viewer: TestBrowser;
let stranger: TestBrowser;
let room: Room;
let openClients: RoomClient[] = [];

beforeAll(async () => {
  server = await startTestServer({ heartbeatMs: 200 });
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
  await invite(owner, room.id, 'editor', editor);
  await invite(owner, room.id, 'viewer', viewer);
});

afterEach(() => {
  for (const client of openClients) {
    client.destroy();
  }
  openClients = [];
});

/** Opens the test room and waits until the document has arrived. */
async function join(person: TestBrowser): Promise<RoomClient> {
  const client = openRoom(server, person, room.id);
  openClients.push(client);
  await expect.poll(() => client.state.status).toBe('online');
  return client;
}

const textOf = (client: RoomClient) => () => client.text.toString();

async function changeRole(person: TestBrowser, role: 'editor' | 'viewer'): Promise<void> {
  const { id } = (await person.send('GET', '/api/me')).json();
  await owner.send('PATCH', `/api/rooms/${room.id}/members/${id}`, { role });
}

describe('opening a connection', () => {
  /** Tries to connect and returns the HTTP status, or 101 when it was accepted. */
  function tryToConnect(roomId: string, headers: { cookie?: string; origin?: string }) {
    const socket = openSocket(server, roomId, headers);
    return new Promise<number | undefined>((resolve) => {
      socket.on('open', () => {
        socket.close();
        resolve(101);
      });
      socket.on('unexpected-response', (request, response) => {
        request.destroy();
        resolve(response.statusCode);
      });
      socket.on('error', () => {});
    });
  }

  test('a member is let in', async () => {
    const { cookie } = viewer;
    expect(await tryToConnect(room.id, { cookie, origin: TEST_ORIGIN })).toBe(101);
  });

  test('a stranger cannot join, and cannot tell whether the room exists', async () => {
    const { cookie } = stranger;
    expect(await tryToConnect(room.id, { cookie, origin: TEST_ORIGIN })).toBe(404);
    expect(await tryToConnect(crypto.randomUUID(), { cookie, origin: TEST_ORIGIN })).toBe(404);
  });

  test('somebody who is not logged in cannot join', async () => {
    expect(await tryToConnect(room.id, { origin: TEST_ORIGIN })).toBe(401);
    expect(await tryToConnect(room.id, { cookie: 'session=fake', origin: TEST_ORIGIN })).toBe(401);
  });

  test('another website cannot connect with a member’s cookie', async () => {
    const { cookie } = owner;
    expect(await tryToConnect(room.id, { cookie, origin: 'https://evil.example' })).toBe(403);
    expect(await tryToConnect(room.id, { cookie })).toBe(403);
  });
});

describe('editing together', () => {
  test('both people see each other’s changes', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    a.text.insert(0, 'Hello');
    await expect.poll(textOf(b)).toBe('Hello');
    b.text.insert(5, ' world');
    await expect.poll(textOf(a)).toBe('Hello world');
  });

  test('a viewer sees changes, and somebody who joins later gets the whole text', async () => {
    const [a, v] = await Promise.all([join(owner), join(viewer)]);
    a.text.insert(0, 'Read me');
    await expect.poll(textOf(v)).toBe('Read me');
    const late = await join(editor);
    expect(late.text.toString()).toBe('Read me');
  });

  test('a new room name reaches everybody at once', async () => {
    const v = await join(viewer);
    await owner.send('PATCH', `/api/rooms/${room.id}`, { title: 'Renamed', language: 'cpp' });
    await expect
      .poll(() => v.state.room)
      .toMatchObject({ title: 'Renamed', language: 'cpp', role: 'viewer' });
  });
});

describe('a viewer cannot edit', () => {
  /** Connects without our client code, like a modified browser that ignores the rules. */
  async function connectModifiedBrowser(person: TestBrowser) {
    const socket = openSocket(server, room.id, { cookie: person.cookie, origin: TEST_ORIGIN });
    const closeCode = new Promise<number>((resolve) => socket.on('close', resolve));
    await new Promise((resolve) => socket.on('open', resolve));
    return { socket, closeCode };
  }

  function forgedDocument(): Y.Doc {
    const doc = new Y.Doc();
    doc.getText('content').insert(0, 'HACKED');
    return doc;
  }

  const forgeries = [
    ['an update', () => encodeUpdate(Y.encodeStateAsUpdate(forgedDocument()))],
    ['a sync answer', () => encodeSyncStep2(forgedDocument(), Y.encodeStateVector(new Y.Doc()))],
  ] as const;

  test.each(forgeries)('even with a modified browser that sends %s', async (_name, forge) => {
    const witness = await join(owner);
    witness.text.insert(0, 'original');

    const { socket, closeCode } = await connectModifiedBrowser(viewer);
    socket.send(forge());
    expect(await closeCode).toBe(CloseCode.editNotAllowed);

    // Nobody saw it, somebody who joins now does not get it, and it is not saved.
    const late = await join(editor);
    expect(late.text.toString()).toBe('original');
    expect(witness.text.toString()).toBe('original');
  });

  test('the same message from an editor is accepted', async () => {
    const witness = await join(owner);
    const { socket } = await connectModifiedBrowser(editor);
    socket.send(encodeUpdate(Y.encodeStateAsUpdate(forgedDocument())));
    await expect.poll(textOf(witness)).toBe('HACKED');
    socket.close();
  });

  test('an editor who becomes a viewer loses the right at once', async () => {
    const witness = await join(owner);
    const { socket, closeCode } = await connectModifiedBrowser(editor);
    await changeRole(editor, 'viewer');
    socket.send(encodeUpdate(Y.encodeStateAsUpdate(forgedDocument())));
    expect(await closeCode).toBe(CloseCode.editNotAllowed);
    expect(witness.text.toString()).toBe('');
  });

  test('a viewer who becomes an editor can type without reconnecting', async () => {
    const [witness, v] = await Promise.all([join(owner), join(viewer)]);
    await changeRole(viewer, 'editor');
    await expect.poll(() => v.canEdit).toBe(true);
    v.text.insert(0, 'now I can');
    await expect.poll(textOf(witness)).toBe('now I can');
    expect(v.state.hasUnsentChanges).toBe(false);
  });
});

describe('losing access while connected', () => {
  test('a removed person is disconnected and does not come back', async () => {
    const client = await join(editor);
    const { id } = (await editor.send('GET', '/api/me')).json();
    await owner.send('DELETE', `/api/rooms/${room.id}/members/${id}`);
    await expect.poll(() => client.state.status).toBe('closed');
    expect(client.state.closeReason).toBe('noAccess');
  });

  test('logging out ends the connection at the next heartbeat', async () => {
    const guest = await signUp(server, `Guest${Date.now()}`);
    await invite(owner, room.id, 'editor', guest);
    const client = await join(guest);
    const { cookie } = guest;
    await guest.send('POST', '/api/logout');
    guest.cookie = cookie; // The browser tab still has the old cookie.
    await expect.poll(() => client.state.status).toBe('closed');
  });
});

describe('cursors', () => {
  const peopleSeenBy = (client: RoomClient) =>
    [...client.awareness.getStates()]
      .filter(([id]) => id !== client.awareness.clientID)
      .map(([, state]) => (state as PresenceState).user?.name)
      .sort();

  test('everybody sees who is there, with different colours, until they leave', async () => {
    const [a, b, v] = await Promise.all([join(owner), join(editor), join(viewer)]);
    await expect.poll(() => peopleSeenBy(a)).toEqual(['Editor', 'Viewer']);
    const colors = [a, b, v].map((client) => client.state.room?.color);
    expect(new Set(colors).size).toBe(3);

    b.disconnect();
    await expect.poll(() => peopleSeenBy(a)).toEqual(['Viewer']);
  });

  test('a cursor is back right after reconnecting, on both sides', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    await expect.poll(() => peopleSeenBy(a)).toEqual(['Editor']);
    b.disconnect();
    await expect.poll(() => peopleSeenBy(a)).toEqual([]);
    b.connect();
    await expect.poll(() => peopleSeenBy(a)).toEqual(['Editor']);
    await expect.poll(() => peopleSeenBy(b)).toEqual(['Owner']);
  });

  test('nobody can use another person’s name', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    b.awareness.setLocalState({ user: { id: 'x', name: 'Owner' }, cursor: null });
    await expect.poll(() => peopleSeenBy(a)).toEqual(['Editor']);
  });

  test('nobody can move or remove another person’s cursor', async () => {
    const [a, b] = await Promise.all([join(owner), join(editor)]);
    await expect.poll(() => peopleSeenBy(b)).toEqual(['Owner']);

    const stolen = new Awareness(new Y.Doc());
    stolen.clientID = a.awareness.clientID;
    stolen.meta.set(stolen.clientID, { clock: 1000, lastUpdated: 0 });
    const { cookie } = viewer;
    const socket = openSocket(server, room.id, { cookie, origin: TEST_ORIGIN });
    const closeCode = new Promise((resolve) => socket.on('close', resolve));
    socket.on('open', () => socket.send(encodeAwareness(stolen, [stolen.clientID])));
    expect(await closeCode).toBe(CloseCode.badMessage);
    expect(peopleSeenBy(b)).toEqual(['Owner']);
    stolen.destroy();
  });
});

describe('bad messages', () => {
  const badMessages: [string, (socket: WebSocket) => void, number][] = [
    ['random bytes', (s) => s.send(Buffer.from([9, 9, 9])), CloseCode.badMessage],
    ['nothing', (s) => s.send(Buffer.alloc(0)), CloseCode.badMessage],
    ['text', (s) => s.send('hello'), CloseCode.badMessage],
    [
      'a broken update',
      (s) => s.send(encodeUpdate(Uint8Array.of(1, 200, 5, 7))),
      CloseCode.badMessage,
    ],
    [
      'too many bytes',
      (s) => s.send(Buffer.alloc(MAX_MESSAGE_BYTES + 1)),
      CloseCode.messageTooLarge,
    ],
  ];

  test.each(badMessages)('%s closes only that connection', async (_name, send, expectedCode) => {
    const [a, b] = await Promise.all([join(owner), join(viewer)]);
    const { cookie } = editor;
    const socket = openSocket(server, room.id, { cookie, origin: TEST_ORIGIN });
    socket.on('error', () => {});
    const closeCode = new Promise((resolve) => socket.on('close', resolve));
    socket.on('open', () => send(socket));
    expect(await closeCode).toBe(expectedCode);

    a.text.insert(0, 'still working');
    await expect.poll(textOf(b)).toBe('still working');
  });

  test('a document cannot grow without limit', async () => {
    const client = await join(editor);
    const chunk = 'x'.repeat(MAX_MESSAGE_BYTES - 1000);
    for (let i = 0; i < 5; i += 1) {
      client.text.insert(0, chunk);
    }
    await expect.poll(() => client.state.status).toBe('closed');
    expect(client.state.closeReason).toBe('tooLarge');
  });
});
