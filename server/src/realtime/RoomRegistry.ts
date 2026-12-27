import type { LiveRoom } from './LiveRoom.ts';

interface Entry {
  room: Promise<LiveRoom>;
  holders: number;
}

/**
 * Makes sure that each room is in memory at most once. Two copies would each get
 * half of the edits, and the last one to save would erase the other's.
 *
 * It counts who is using a room, like std::shared_ptr in C++. The first `acquire`
 * loads it, and the last `release` saves it and frees the memory.
 */
export class RoomRegistry {
  readonly #entries = new Map<string, Entry>();
  readonly #loadRoom: (roomId: string) => Promise<LiveRoom>;

  constructor(loadRoom: (roomId: string) => Promise<LiveRoom>) {
    this.#loadRoom = loadRoom;
  }

  async acquire(roomId: string): Promise<LiveRoom> {
    // There is no `await` between looking and counting, so two people who arrive at
    // the same moment share one entry.
    let entry = this.#entries.get(roomId);
    if (!entry) {
      entry = { room: this.#loadRoom(roomId), holders: 0 };
      this.#entries.set(roomId, entry);
    }
    entry.holders += 1;
    try {
      return await entry.room;
    } catch (error) {
      // Loading failed. Remove it, so that the next person tries again.
      if (this.#entries.get(roomId) === entry) {
        this.#entries.delete(roomId);
      }
      throw error;
    }
  }

  async release(roomId: string): Promise<void> {
    const entry = this.#entries.get(roomId);
    if (!entry) {
      return;
    }
    entry.holders -= 1;
    if (entry.holders > 0) {
      return;
    }
    const room = await entry.room;
    await room.saveUntilStored();
    // Somebody may have come in, and even left again, while we were saving.
    if (entry.holders === 0 && this.#entries.get(roomId) === entry) {
      this.#entries.delete(roomId);
      room.destroy();
    }
  }

  /** The room, if somebody has it open. */
  async find(roomId: string): Promise<LiveRoom | undefined> {
    // A failed load is reported to the person who was opening the room, not here.
    return this.#entries.get(roomId)?.room.catch(() => undefined);
  }

  async all(): Promise<LiveRoom[]> {
    const rooms = await Promise.all([...this.#entries.keys()].map((roomId) => this.find(roomId)));
    return rooms.filter((room) => room !== undefined);
  }
}
