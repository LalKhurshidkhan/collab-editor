import type { User } from '@collab/shared';
import type { FastifyRequest } from 'fastify';
import type { Database } from '../database.ts';
import { HttpError } from '../http/errors.ts';
import { findSessionUser } from './sessions.ts';

/** Returns the logged-in user, or answers the request with 401. */
export async function requireUser(database: Database, request: FastifyRequest): Promise<User> {
  const user = await findSessionUser(database, request.headers.cookie);
  if (!user) {
    throw new HttpError(401, 'Log in to continue.');
  }
  return user;
}
