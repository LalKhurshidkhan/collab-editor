import type { Role, Room, User } from '@collab/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth/requireUser.ts';
import type { Database } from '../database.ts';
import { HttpError } from '../http/errors.ts';
import { findRoom } from './rooms.ts';

/**
 * Every request about a room starts here. It finds the room for the logged-in person
 * and checks that their role allows the action.
 */
export async function requireRoom(
  database: Database,
  request: FastifyRequest,
  isAllowed: (role: Role) => boolean,
): Promise<{ room: Room; user: User }> {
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
  return { room, user };
}

export const anyRole = () => true;

/** Reads an id from the address. Something that is not an id cannot match anything. */
export function readId(request: FastifyRequest, name: string): string {
  const id = z.uuid().safeParse((request.params as Record<string, string>)[name]);
  if (!id.success) {
    throw notFound();
  }
  return id.data;
}

export function notFound(): HttpError {
  return new HttpError(404, 'Not found, or you do not have access.');
}
