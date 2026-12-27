import {
  acceptInviteSchema,
  type CreatedInvite,
  canEdit,
  canManagePeople,
  changeRoleSchema,
  createInviteSchema,
  createRoomSchema,
  type Invite,
  type Member,
  type Role,
  type Room,
  updateRoomSchema,
} from '@collab/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth/requireUser.ts';
import type { Database } from '../database.ts';
import { HttpError } from '../http/errors.ts';
import type { RealtimeServer } from '../realtime/RealtimeServer.ts';
import { acceptInvite, createInvite, listInvites, revokeInvite } from './invites.ts';
import { changeRole, listMembers, removeMember } from './members.ts';
import { createRoom, findRoom, listRooms, updateRoom } from './rooms.ts';

const anyRole = () => true;

interface RoomRouteDependencies {
  database: Database;
  realtime: RealtimeServer;
}

export function registerRoomRoutes(
  app: FastifyInstance,
  { database, realtime }: RoomRouteDependencies,
): void {
  /**
   * Every room route starts here. It finds the room for the logged-in person and
   * checks that their role allows the action.
   */
  async function requireRoom(
    request: FastifyRequest,
    isAllowed: (role: Role) => boolean,
  ): Promise<Room> {
    const user = await requireUser(database, request);
    const room = await findRoom(database, readId(request, 'roomId'), user.id);
    if (!room) {
      // The same answer for "does not exist" and "not yours", so a stranger cannot
      // find out which rooms exist.
      throw notFound();
    }
    if (!isAllowed(room.role)) {
      throw new HttpError(403, 'Your role in this room does not allow this.');
    }
    return room;
  }

  app.get('/api/rooms', async (request): Promise<Room[]> => {
    const user = await requireUser(database, request);
    return listRooms(database, user.id);
  });

  app.post('/api/rooms', async (request, reply): Promise<Room> => {
    const user = await requireUser(database, request);
    const input = createRoomSchema.parse(request.body);
    const room = await createRoom(database, user.id, input);
    return reply.code(201).send(room);
  });

  app.get('/api/rooms/:roomId', (request): Promise<Room> => requireRoom(request, anyRole));

  app.patch('/api/rooms/:roomId', async (request): Promise<Room> => {
    const room = await requireRoom(request, canEdit);
    const changes = updateRoomSchema.parse(request.body);
    const updated = await updateRoom(database, room.id, changes);
    await realtime.refreshRoom(room.id);
    return { ...room, ...updated };
  });

  app.get('/api/rooms/:roomId/members', async (request): Promise<Member[]> => {
    const room = await requireRoom(request, canManagePeople);
    return listMembers(database, room.id);
  });

  app.patch('/api/rooms/:roomId/members/:userId', async (request, reply) => {
    const room = await requireRoom(request, canManagePeople);
    const { role } = changeRoleSchema.parse(request.body);
    const userId = readId(request, 'userId');
    if (!(await changeRole(database, room.id, userId, role))) {
      throw notFound();
    }
    await realtime.refreshRoom(room.id);
    return reply.code(204).send();
  });

  app.delete('/api/rooms/:roomId/members/:userId', async (request, reply) => {
    const room = await requireRoom(request, canManagePeople);
    const userId = readId(request, 'userId');
    if (!(await removeMember(database, room.id, userId))) {
      throw notFound();
    }
    await realtime.refreshRoom(room.id);
    return reply.code(204).send();
  });

  app.get('/api/rooms/:roomId/invites', async (request): Promise<Invite[]> => {
    const room = await requireRoom(request, canManagePeople);
    return listInvites(database, room.id);
  });

  app.post('/api/rooms/:roomId/invites', async (request, reply): Promise<CreatedInvite> => {
    const room = await requireRoom(request, canManagePeople);
    const { role } = createInviteSchema.parse(request.body);
    return reply.code(201).send(await createInvite(database, room.id, role));
  });

  app.delete('/api/rooms/:roomId/invites/:inviteId', async (request, reply) => {
    const room = await requireRoom(request, canManagePeople);
    await revokeInvite(database, room.id, readId(request, 'inviteId'));
    return reply.code(204).send();
  });

  app.post('/api/invites/accept', async (request): Promise<{ roomId: string }> => {
    const user = await requireUser(database, request);
    const { token } = acceptInviteSchema.parse(request.body);
    const roomId = await acceptInvite(database, token, user.id);
    if (!roomId) {
      throw new HttpError(404, 'This invite link does not work any more. Ask for a new one.');
    }
    return { roomId };
  });
}

/** Reads an id from the address. Something that is not an id cannot match anything. */
function readId(request: FastifyRequest, name: string): string {
  const id = z.uuid().safeParse((request.params as Record<string, string>)[name]);
  if (!id.success) {
    throw notFound();
  }
  return id.data;
}

function notFound(): HttpError {
  return new HttpError(404, 'Not found, or you do not have access.');
}
