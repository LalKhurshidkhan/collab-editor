import type { LiveRoom } from './LiveRoom.ts';

interface RoomRegistryOptions {
  load: (roomId: string) => Promise<LiveRoom>;
  /** Runs before an unused room is freed. */
  store: (roomId: string, room: LiveRoom) => Promise<void>;
}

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
  readonly #unloading = new Set<Promise<void>>();
  readonly #options: RoomRegistryOptions;

  constructor(options: RoomRegistryOptions) {
    this.#options = options;
  }

  async acquire(roomId: string): Promise<LiveRoom> {
    // There is no `await` between looking and counting, so two people who arrive at
    // the same moment share one entry.
    let entry = this.#entries.get(roomId);
    if (!entry) {
      entry = { room: this.#options.load(roomId), holders: 0 };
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

  release(roomId: string): void {
    const entry = this.#entries.get(roomId);
    if (!entry) {
      return;
    }
    entry.holders -= 1;
    if (entry.holders === 0) {
      const unloading = this.#unload(roomId, entry);
      this.#unloading.add(unloading);
      unloading.finally(() => this.#unloading.delete(unloading));
    }
  }

  /** Resolves when no room is still being stored. */
  async whenIdle(): Promise<void> {
    await Promise.all(this.#unloading);
  }

  async #unload(roomId: string, entry: Entry): Promise<void> {
    const room = await entry.room;
    await this.#options.store(roomId, room);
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
