import type { Language, Room } from '@collab/shared';
import type { Database } from '../database.ts';

const ROOM_COLUMNS = `
  rooms.id, rooms.title, rooms.language, room_members.role,
  (SELECT id FROM versions WHERE room_id = rooms.id ORDER BY id DESC LIMIT 1)
    AS "latestVersionId"`;

export async function createRoom(
  database: Database,
  ownerId: string,
  { title, language }: { title: string; language: Language },
): Promise<Room> {
  // One statement creates the room and its owner, so a room can never exist
  // without an owner, even if the server stops at a bad moment.
  const { rows } = await database.query<Room>(
    `WITH room AS (
       INSERT INTO rooms (title, language) VALUES ($1, $2) RETURNING id, title, language
     ), owner AS (
       INSERT INTO room_members (room_id, user_id, role) SELECT id, $3, 'owner' FROM room
     )
     SELECT id, title, language, 'owner' AS role, NULL AS "latestVersionId" FROM room`,
    [title, language, ownerId],
  );
  return rows[0] as Room;
}

/** The rooms a person is in, most recently changed first. */
export async function listRooms(database: Database, userId: string): Promise<Room[]> {
  const { rows } = await database.query<Room>(
    `SELECT ${ROOM_COLUMNS}
     FROM room_members JOIN rooms ON rooms.id = room_members.room_id
     WHERE room_members.user_id = $1
     ORDER BY rooms.updated_at DESC, rooms.id`,
    [userId],
  );
  return rows;
}

/** Finds a room for one of its members. Returns null for everybody else. */
export async function findRoom(
  database: Database,
  roomId: string,
  userId: string,
): Promise<Room | null> {
  const { rows } = await database.query<Room>(
    `SELECT ${ROOM_COLUMNS}
     FROM room_members JOIN rooms ON rooms.id = room_members.room_id
     WHERE rooms.id = $1 AND room_members.user_id = $2`,
    [roomId, userId],
  );
  return rows[0] ?? null;
}

export async function updateRoom(
  database: Database,
  roomId: string,
  changes: { title?: string | undefined; language?: Language | undefined },
): Promise<{ title: string; language: Language }> {
  const { rows } = await database.query(
    `UPDATE rooms
     SET title = coalesce($2, title), language = coalesce($3, language), updated_at = now()
     WHERE id = $1
     RETURNING title, language`,
    [roomId, changes.title, changes.language],
  );
  return rows[0];
}
