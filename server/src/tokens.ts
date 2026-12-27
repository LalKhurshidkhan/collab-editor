import { createHash, randomBytes } from 'node:crypto';

/**
 * Secret tokens for login cookies and invite links. The person gets the token and
 * the database gets only its hash, so a leaked database does not leak access.
 *
 * Plain SHA-256 is enough here, unlike for passwords: a token is 256 random bits,
 * so nobody can guess it, and there is no need for a deliberately slow hash.
 */
export function createToken(): { token: string; hash: Buffer } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
