import type { CreatedInvite, Invite, InviteRole } from '@collab/shared';
import { type Database, inTransaction } from '../database.ts';
import { createToken, hashToken } from '../tokens.ts';

const INVITE_DAYS = 7;

export async function createInvite(
  database: Database,
  roomId: string,
  role: InviteRole,
): Promise<CreatedInvite> {
  const { token, hash } = createToken();
  const { rows } = await database.query<Invite>(
    `INSERT INTO invites (room_id, role, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))
     RETURNING id, role, expires_at AS "expiresAt"`,
    [roomId, role, hash, INVITE_DAYS],
  );
  return { ...(rows[0] as Invite), token };
}

/** The links that still work. */
export async function listInvites(database: Database, roomId: string): Promise<Invite[]> {
  const { rows } = await database.query<Invite>(
    `SELECT id, role, expires_at AS "expiresAt" FROM invites
     WHERE room_id = $1 AND revoked_at IS NULL AND expires_at > now()
     ORDER BY created_at`,
    [roomId],
  );
  return rows;
}

export async function revokeInvite(
  database: Database,
  roomId: string,
  inviteId: string,
): Promise<void> {
  await database.query(
    `UPDATE invites SET revoked_at = now()
     WHERE id = $1 AND room_id = $2 AND revoked_at IS NULL`,
    [inviteId, roomId],
  );
}

/**
 * Adds the person to the invite's room and returns the room id, or null when the
 * link does not work any more.
 *
 * Someone who is already a member keeps the role they have. If a link could change
 * a role, a person the owner had just made a viewer could undo that with an old
 * editor link.
 */
export function acceptInvite(
  database: Database,
  token: string,
  userId: string,
): Promise<string | null> {
  return inTransaction(database, async (client) => {
    // FOR UPDATE locks the invite, so it cannot be turned off between this check
    // and the insert below.
    const { rows } = await client.query<{ roomId: string; role: InviteRole }>(
      `SELECT room_id AS "roomId", role FROM invites
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
       FOR UPDATE`,
      [hashToken(token)],
    );
    const invite = rows[0];
    if (!invite) {
      return null;
    }
    await client.query(
      `INSERT INTO room_members (room_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [invite.roomId, userId, invite.role],
    );
    return invite.roomId;
  });
}
