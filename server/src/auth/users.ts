import type { User } from '@collab/shared';
import type { Database } from '../database.ts';

interface UserWithPassword extends User {
  passwordHash: string;
}

/** Creates an account, or returns null when the email address is already used. */
export async function createUser(
  database: Database,
  { email, displayName, passwordHash }: Omit<UserWithPassword, 'id'>,
): Promise<User | null> {
  // The database decides whether the email is free. Checking first with a SELECT
  // would leave a gap in which two sign-ups could both see "free".
  const { rows } = await database.query<User>(
    `INSERT INTO users (email, display_name, password_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, email, display_name AS "displayName"`,
    [email, displayName, passwordHash],
  );
  return rows[0] ?? null;
}

export async function findUserByEmail(
  database: Database,
  email: string,
): Promise<UserWithPassword | null> {
  const { rows } = await database.query<UserWithPassword>(
    `SELECT id, email, display_name AS "displayName", password_hash AS "passwordHash"
     FROM users WHERE email = $1`,
    [email],
  );
  return rows[0] ?? null;
}
