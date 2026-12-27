import type { Version, VersionWithContent } from '@collab/shared';
import type { Database } from '../database.ts';

const VERSION_COLUMNS = `
  versions.id, versions.kind, versions.name, versions.restored_from AS "restoredFrom",
  versions.created_at AS "createdAt", users.display_name AS "authorName"`;

/** All versions of a room, newest first, without their text. */
export async function listVersions(database: Database, roomId: string): Promise<Version[]> {
  const { rows } = await database.query<Version>(
    `SELECT ${VERSION_COLUMNS}
     FROM versions LEFT JOIN users ON users.id = versions.author_id
     WHERE versions.room_id = $1
     ORDER BY versions.id DESC`,
    [roomId],
  );
  return rows;
}

export async function findVersion(
  database: Database,
  roomId: string,
  versionId: string,
): Promise<VersionWithContent | null> {
  const { rows } = await database.query<VersionWithContent>(
    `SELECT ${VERSION_COLUMNS}, versions.content
     FROM versions LEFT JOIN users ON users.id = versions.author_id
     WHERE versions.id = $1 AND versions.room_id = $2`,
    [versionId, roomId],
  );
  return rows[0] ?? null;
}

/**
 * Saves a version without anybody asking for it. Does nothing when the text is the
 * same as in the newest version, or when that version is not old enough yet. For a
 * room without versions, the age counts from its creation.
 *
 * The database makes the whole decision, so it still works after a server restart.
 */
export async function addAutomaticVersion(
  database: Database,
  roomId: string,
  content: string,
  minimumAgeSeconds: number,
): Promise<boolean> {
  const { rowCount } = await database.query(
    `INSERT INTO versions (room_id, kind, content)
     SELECT rooms.id, 'auto', $2
     FROM rooms LEFT JOIN LATERAL (
       SELECT content, created_at FROM versions
       WHERE room_id = rooms.id ORDER BY id DESC LIMIT 1
     ) AS newest ON true
     WHERE rooms.id = $1
       AND coalesce(newest.content, '') <> $2
       AND coalesce(newest.created_at, rooms.created_at) <= now() - make_interval(secs => $3)`,
    [roomId, toStorableText(content), minimumAgeSeconds],
  );
  return rowCount === 1;
}

export async function addNamedVersion(
  database: Database,
  roomId: string,
  version: { name: string; content: string; authorId: string },
): Promise<void> {
  await database.query(
    `INSERT INTO versions (room_id, kind, name, content, author_id)
     VALUES ($1, 'named', $2, $3, $4)`,
    [roomId, version.name, toStorableText(version.content), version.authorId],
  );
}

export async function addRestoreVersion(
  database: Database,
  roomId: string,
  version: { restoredFrom: string; content: string; authorId: string },
): Promise<void> {
  await database.query(
    `INSERT INTO versions (room_id, kind, restored_from, content, author_id)
     VALUES ($1, 'restore', $2, $3, $4)`,
    [roomId, version.restoredFrom, toStorableText(version.content), version.authorId],
  );
}

/** PostgreSQL text cannot contain the character with code 0, so leave it out. */
function toStorableText(content: string): string {
  return content.replaceAll('\0', '');
}
