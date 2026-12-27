import type { Room, RoomClient } from '@collab/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  createRoom,
  invite,
  openRoom,
  runServer,
  signUp,
  startTestServer,
  type TestBrowser,
  type TestServer,
} from './helpers.ts';

let server: TestServer;
let ana: TestBrowser;
let ben: TestBrowser;
let cleo: TestBrowser;
let room: Room;
let openClients: RoomClient[] = [];

beforeAll(async () => {
  server = await startTestServer();
  [ana, ben, cleo] = await Promise.all([
    signUp(server, 'Ana'),
    signUp(server, 'Ben'),
    signUp(server, 'Cleo'),
  ]);
});

afterAll(() => server.close());

beforeEach(async () => {
  room = await createRoom(ana);
  await invite(ana, room.id, 'editor', ben);
  await invite(ana, room.id, 'editor', cleo);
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

const textOf = (client: RoomClient) => () => client.text.toString();

describe('two people who edit offline', () => {
  test('end up with the same document and lose nothing', async () => {
    const [a, b] = await Promise.all([join(ana), join(ben)]);
    a.text.insert(0, 'one two three');
    await expect.poll(textOf(b)).toBe('one two three');

    a.disconnect();
    b.disconnect();
    a.text.insert(0, 'ANA ');
    a.text.insert(a.text.length, ' end');
    b.text.insert(4, 'BEN ');
    b.text.delete(b.text.length - 5, 5); // Ben deletes "three".
    expect(a.text.toString()).toBe('ANA one two three end');
    expect(b.text.toString()).toBe('one BEN two ');
    expect([a.state.hasUnsentChanges, b.state.hasUnsentChanges]).toEqual([true, true]);

    a.connect();
    b.connect();
    await expect.poll(textOf(a)).toBe('ANA one BEN two  end');
    await expect.poll(textOf(b)).toBe('ANA one BEN two  end');
    expect([a.state.hasUnsentChanges, b.state.hasUnsentChanges]).toEqual([false, false]);
  });

  test('keep both texts when they typed in exactly the same place', async () => {
    const [a, b] = await Promise.all([join(ana), join(ben)]);
    a.disconnect();
    b.disconnect();
    a.text.insert(0, 'aaaa');
    b.text.insert(0, 'bbbb');
    a.connect();
    b.connect();
    await expect.poll(() => a.text.length).toBe(8);
    await expect.poll(textOf(b)).toBe(a.text.toString());
    // Each person's word stays in one piece. Only the order is up to Yjs.
    expect(['aaaabbbb', 'bbbbaaaa']).toContain(a.text.toString());
  });
});

/**
 * Three people type, delete, disconnect and reconnect at random. Every typed
 * character is unique, so we can tell exactly which ones must be there at the end.
 */
test.each([1, 2, 3, 4, 5, 6])('random editing and reconnecting, run %i', async (seed) => {
  const random = createRandom(seed);
  const pick = (limit: number) => Math.floor(random() * limit);
  const clients = await Promise.all([join(ana), join(ben), join(cleo)]);
  const expected = new Set<string>();
  let nextCharacter = 0x4e00;

  for (let step = 0; step < 300; step += 1) {
    const client = clients[pick(clients.length)] as RoomClient;
    const action = random();
    if (action < 0.7) {
      const character = String.fromCodePoint(nextCharacter);
      nextCharacter += 1;
      client.text.insert(pick(client.text.length + 1), character);
      expected.add(character);
    } else if (action < 0.85 && client.text.length > 0) {
      const position = pick(client.text.length);
      expected.delete(client.text.toString().charAt(position));
      client.text.delete(position, 1);
    } else if (client.state.status === 'offline') {
      client.connect();
    } else {
      client.disconnect();
    }
    if (step % 10 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 2)); // Let messages travel.
    }
  }

  for (const client of clients) {
    client.connect();
  }
  await expect.poll(() => clients.every((client) => client.state.status === 'online')).toBe(true);
  const late = await join(ana);
  await expect.poll(() => late.text.length).toBe(expected.size);
  for (const client of clients) {
    await expect.poll(textOf(client)).toBe(late.text.toString());
  }
  expect([...late.text.toString()].sort()).toEqual([...expected].sort());
});

describe('when the server restarts', () => {
  test('the text is saved, and open clients reconnect with their offline changes', async () => {
    const own = await startTestServer();
    const person = await signUp(own, 'Rita');
    const restartRoom = await createRoom(person);
    const client = openRoom(own, person, restartRoom.id);
    openClients.push(client);
    await expect.poll(() => client.state.status).toBe('online');
    client.text.insert(0, 'before the restart');

    // Stop at once, before the saver's usual pause of 2 seconds is over.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const port = Number(new URL(own.webSocketUrl).port);
    await own.stop();
    await expect.poll(() => client.state.status).not.toBe('online');
    client.text.insert(client.text.length, ', during it');

    const restarted = await runServer(own.config, { port });
    const { rows } = await restarted.database.query('SELECT document FROM rooms');
    expect(rows[0].document).not.toBeNull();
    await expect.poll(() => client.state.status, { timeout: 5000 }).toBe('online');

    const late = openRoom(restarted, person, restartRoom.id);
    openClients.push(late);
    await expect.poll(textOf(late)).toBe('before the restart, during it');
    await restarted.stop();
    await own.close();
  });
});

/** A small random generator (mulberry32) that repeats exactly for the same seed. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
