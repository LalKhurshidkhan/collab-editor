import type { Room, User } from '@collab/shared';
import { findSessionUser } from '../auth/sessions.ts';
import type { Database } from '../database.ts';
import { findRoom } from '../rooms/rooms.ts';

export interface Access {
  user: User;
  room: Room;
}

export type AccessResult = Access | 'notLoggedIn' | 'noRoom';

/** Decides whether the owner of this cookie may be in this room, and with which role. */
export async function checkAccess(
  database: Database,
  cookieHeader: string | undefined,
  roomId: string,
): Promise<AccessResult> {
  const user = await findSessionUser(database, cookieHeader);
  if (!user) {
    return 'notLoggedIn';
  }
  const room = await findRoom(database, roomId, user.id);
  return room ? { user, room } : 'noRoom';
}
