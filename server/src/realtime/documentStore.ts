import type { Database } from '../database.ts';

/** Reads a room's saved Yjs document. Returns null when nobody has typed yet. */
export async function loadDocument(database: Database, roomId: string): Promise<Uint8Array | null> {
  const { rows } = await database.query('SELECT document FROM rooms WHERE id = $1', [roomId]);
  return rows[0]?.document ?? null;
}

export async function saveDocument(
  database: Database,
  roomId: string,
  document: Uint8Array,
): Promise<void> {
  await database.query('UPDATE rooms SET document = $2, updated_at = now() WHERE id = $1', [
    roomId,
    document,
  ]);
}
