import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';

/**
 * Argon2id is slow and uses a lot of memory on purpose, which makes guessing
 * stolen hashes expensive. The library adds a random salt and stores the salt and
 * settings inside the hash text. Its defaults follow the Argon2 authors' advice.
 */
export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password);
}

const hashForUnknownUsers = hashPassword(randomBytes(32).toString('hex'));

/**
 * Checks a password. When the account does not exist, it still does the same slow
 * work against a dummy hash. Otherwise a fast "no" would tell an attacker which
 * email addresses have accounts.
 */
export async function verifyPassword(
  storedHash: string | undefined,
  password: string,
): Promise<boolean> {
  const matches = await argon2.verify(storedHash ?? (await hashForUnknownUsers), password);
  return storedHash !== undefined && matches;
}
