import type { CreatedInvite, InviteRole, Member, Room } from '@collab/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { signUp, startTestServer, type TestBrowser, type TestServer } from './helpers.ts';

let server: TestServer;
let owner: TestBrowser;
let editor: TestBrowser;
let viewer: TestBrowser;
let stranger: TestBrowser;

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

let room: Room;

beforeEach(async () => {
  room = (await owner.send('POST', '/api/rooms', { title: 'Notes', language: 'plain' })).json();
  await join(editor, 'editor');
  await join(viewer, 'viewer');
});

async function createInvite(role: InviteRole): Promise<CreatedInvite> {
  return (await owner.send('POST', `/api/rooms/${room.id}/invites`, { role })).json();
}

async function join(person: TestBrowser, role: InviteRole) {
  const { token } = await createInvite(role);
  return person.send('POST', '/api/invites/accept', { token });
}

async function findMember(name: string): Promise<Member | undefined> {
  const members: Member[] = (await owner.send('GET', `/api/rooms/${room.id}/members`)).json();
  return members.find((member) => member.displayName === name);
}

test('the creator is the owner, and only members see the room in their list', async () => {
  expect(room).toMatchObject({ title: 'Notes', language: 'plain', role: 'owner' });

  const list = (await viewer.send('GET', '/api/rooms')).json() as Room[];
  expect(list.find(({ id }) => id === room.id)?.role).toBe('viewer');
  expect((await stranger.send('GET', '/api/rooms')).json()).toEqual([]);
});

describe('who may do what', () => {
  // Each row: the action, then the expected status for each kind of person.
  const actions = [
    { name: 'open the room', method: 'GET', path: '', codes: [200, 200, 200, 404] },
    {
      name: 'rename the room',
      method: 'PATCH',
      path: '',
      body: { title: 'New name' },
      codes: [200, 200, 403, 404],
    },
    { name: 'list the people', method: 'GET', path: '/members', codes: [200, 403, 403, 404] },
    { name: 'list the links', method: 'GET', path: '/invites', codes: [200, 403, 403, 404] },
    {
      name: 'create a link',
      method: 'POST',
      path: '/invites',
      body: { role: 'editor' },
      codes: [201, 403, 403, 404],
    },
  ] as const;

  test.each(actions)('$name', async ({ method, path, codes, ...action }) => {
    const body = 'body' in action ? action.body : undefined;
    const people = [owner, editor, viewer, stranger];
    const responses = await Promise.all(
      people.map((person) => person.send(method, `/api/rooms/${room.id}${path}`, body)),
    );
    expect(responses.map((response) => response.statusCode)).toEqual(codes);
  });

  test('a viewer cannot promote themselves', async () => {
    const me = await findMember('Viewer');
    const path = `/api/rooms/${room.id}/members/${me?.userId}`;
    expect((await viewer.send('PATCH', path, { role: 'editor' })).statusCode).toBe(403);
    expect((await findMember('Viewer'))?.role).toBe('viewer');
  });

  test('a room that does not exist looks the same as one that is not yours', async () => {
    const notMine = await stranger.send('GET', `/api/rooms/${room.id}`);
    const missing = await stranger.send('GET', `/api/rooms/${crypto.randomUUID()}`);
    const nonsense = await stranger.send('GET', '/api/rooms/not-an-id');
    expect([missing.statusCode, missing.body]).toEqual([notMine.statusCode, notMine.body]);
    expect([nonsense.statusCode, nonsense.body]).toEqual([notMine.statusCode, notMine.body]);
  });
});

describe('managing people', () => {
  test('the owner can change a role', async () => {
    const member = await findMember('Viewer');
    const path = `/api/rooms/${room.id}/members/${member?.userId}`;
    expect((await owner.send('PATCH', path, { role: 'editor' })).statusCode).toBe(204);
    expect((await findMember('Viewer'))?.role).toBe('editor');
  });

  test('nobody can be made an owner, and the owner cannot be changed or removed', async () => {
    const [ownerMember, editorMember] = await Promise.all([
      findMember('Owner'),
      findMember('Editor'),
    ]);
    const members = `/api/rooms/${room.id}/members`;
    const promote = await owner.send('PATCH', `${members}/${editorMember?.userId}`, {
      role: 'owner',
    });
    const demote = await owner.send('PATCH', `${members}/${ownerMember?.userId}`, {
      role: 'viewer',
    });
    const remove = await owner.send('DELETE', `${members}/${ownerMember?.userId}`);
    expect([promote.statusCode, demote.statusCode, remove.statusCode]).toEqual([400, 404, 404]);
    expect((await findMember('Owner'))?.role).toBe('owner');
  });

  test('a removed person loses access and cannot return with an old link', async () => {
    const { token } = await createInvite('editor');
    const member = await findMember('Editor');
    await owner.send('DELETE', `/api/rooms/${room.id}/members/${member?.userId}`);

    expect((await editor.send('GET', `/api/rooms/${room.id}`)).statusCode).toBe(404);
    const retry = await editor.send('POST', '/api/invites/accept', { token });
    expect(retry.statusCode).toBe(404);
  });
});

describe('invite links', () => {
  test('need a login', async () => {
    const { token } = await createInvite('editor');
    const response = await server.app.inject({
      method: 'POST',
      url: '/api/invites/accept',
      headers: { origin: 'http://localhost:3000' },
      payload: { token },
    });
    expect(response.statusCode).toBe(401);
  });

  test('stop working when the owner turns them off', async () => {
    const invite = await createInvite('editor');
    await owner.send('DELETE', `/api/rooms/${room.id}/invites/${invite.id}`);
    const response = await stranger.send('POST', '/api/invites/accept', { token: invite.token });
    expect(response.statusCode).toBe(404);
  });

  test('stop working when they expire', async () => {
    const invite = await createInvite('editor');
    await server.database.query(
      `UPDATE invites SET expires_at = now() - interval '1 second' WHERE id = $1`,
      [invite.id],
    );
    const response = await stranger.send('POST', '/api/invites/accept', { token: invite.token });
    expect(response.statusCode).toBe(404);
  });

  test('do not change the role of somebody who is already in the room', async () => {
    await join(viewer, 'editor');
    expect((await findMember('Viewer'))?.role).toBe('viewer');
  });

  test('are stored as a hash, and the list does not repeat the token', async () => {
    const { id, token } = await createInvite('viewer');
    const { rows } = await server.database.query('SELECT * FROM invites WHERE id = $1', [id]);
    expect(rows[0].token_hash.toString('utf8')).not.toContain(token);

    const list = await owner.send('GET', `/api/rooms/${room.id}/invites`);
    expect(list.body).toContain(id);
    expect(list.body).not.toContain(token);
  });
});

test('the database refuses a second owner, even if the server had a bug', async () => {
  const member = await findMember('Editor');
  const makeOwner = server.database.query(
    `UPDATE room_members SET role = 'owner' WHERE room_id = $1 AND user_id = $2`,
    [room.id, member?.userId],
  );
  await expect(makeOwner).rejects.toThrow(/room_members_one_owner_idx/);
});
