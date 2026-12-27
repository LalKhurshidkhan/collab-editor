import type { User } from '@collab/shared';
import { fastifyCookie } from '@fastify/cookie';
import type { Database } from '../database.ts';
import { createToken, hashToken } from '../tokens.ts';

export const SESSION_COOKIE = 'session';
export const SESSION_SECONDS = 7 * 24 * 60 * 60;

/** Starts a session and returns the secret token for the cookie. */
export async function createSession(database: Database, userId: string): Promise<string> {
  const { token, hash } = createToken();
  await database.query('DELETE FROM sessions WHERE expires_at < now()');
  await database.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [hash, userId, SESSION_SECONDS],
  );
  return token;
}

/**
 * Finds who is logged in from the raw Cookie header. Normal requests and WebSocket
 * connections both use this one function, so they can never disagree.
 */
export async function findSessionUser(
  database: Database,
  cookieHeader: string | undefined,
): Promise<User | null> {
  const token = readSessionToken(cookieHeader);
  if (!token) {
    return null;
  }
  const { rows } = await database.query<User>(
    `SELECT users.id, users.email, users.display_name AS "displayName"
     FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export async function deleteSession(
  database: Database,
  cookieHeader: string | undefined,
): Promise<void> {
  const token = readSessionToken(cookieHeader);
  if (token) {
    await database.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  }
}

function readSessionToken(cookieHeader: string | undefined): string | undefined {
  return cookieHeader ? fastifyCookie.parse(cookieHeader)[SESSION_COOKIE] : undefined;
}
