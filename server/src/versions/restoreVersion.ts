import type { VersionWithContent } from '@collab/shared';
import type { Database } from '../database.ts';
import type { LiveRoom } from '../realtime/LiveRoom.ts';
import { addAutomaticVersion, addRestoreVersion } from './versions.ts';

/**
 * Brings back the text of an old version, as a normal edit that everybody receives.
 * The current text is saved as a version first, so nothing is ever lost.
 */
export async function restoreVersion(
  database: Database,
  roomId: string,
  room: LiveRoom,
  version: VersionWithContent,
  authorId: string,
): Promise<void> {
  // Somebody may type while we wait for the database. In that case the saved text is
  // already out of date, so save again. It is the same idea as a compare_exchange
  // loop in C++: only go on when nothing changed in between.
  let saved: string;
  do {
    saved = room.text;
    await addAutomaticVersion(database, roomId, saved, 0);
  } while (room.text !== saved);

  room.replaceText(version.content);
  await addRestoreVersion(database, roomId, {
    restoredFrom: version.id,
    content: version.content,
    authorId,
  });
}
