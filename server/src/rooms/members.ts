import type { InviteRole, Member } from '@collab/shared';
import { type Database, inTransaction } from '../database.ts';

export async function listMembers(database: Database, roomId: string): Promise<Member[]> {
  const { rows } = await database.query<Member>(
    `SELECT users.id AS "userId", users.display_name AS "displayName", users.email,
            room_members.role
     FROM room_members JOIN users ON users.id = room_members.user_id
     WHERE room_members.room_id = $1
     ORDER BY room_members.joined_at, users.id`,
    [roomId],
  );
  return rows;
}

/** Returns false when the person is not in the room or is its owner. */
export async function changeRole(
  database: Database,
  roomId: string,
  userId: string,
  role: InviteRole,
): Promise<boolean> {
  const { rowCount } = await database.query(
    `UPDATE room_members SET role = $3
     WHERE room_id = $1 AND user_id = $2 AND role <> 'owner'`,
    [roomId, userId, role],
  );
  return rowCount === 1;
}

/**
 * Removes a person and turns off every invite link of the room. Otherwise the
 * removed person could open an old link and be back a second later.
 */
export function removeMember(database: Database, roomId: string, userId: string): Promise<boolean> {
  return inTransaction(database, async (client) => {
    const { rowCount } = await client.query(
      `DELETE FROM room_members WHERE room_id = $1 AND user_id = $2 AND role <> 'owner'`,
      [roomId, userId],
    );
    if (rowCount !== 1) {
      return false;
    }
    await client.query(
      'UPDATE invites SET revoked_at = now() WHERE room_id = $1 AND revoked_at IS NULL',
      [roomId],
    );
    return true;
  });
}
