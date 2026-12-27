import { setTimeout as sleep } from 'node:timers/promises';

const QUIET_MS = 2000;
const LONGEST_WAIT_MS = 10_000;

interface SaverOptions {
  write: () => Promise<void>;
  onError: (error: unknown) => void;
}

/**
 * Decides when a document is written to the database. Writing on every key press
 * would be wasteful, so it waits for a short pause in the typing. If the typing
 * never pauses, it still writes every 10 seconds.
 *
 * Writes never overlap, and a failed write is tried again.
 */
export class DocumentSaver {
  readonly #options: SaverOptions;
  #hasChanges = false;
  #oldestChangeAt: number | null = null;
  #timer: NodeJS.Timeout | undefined;
  #lastWrite: Promise<void> = Promise.resolve();

  constructor(options: SaverOptions) {
    this.#options = options;
  }

  /** Call this after every change to the document. */
  markChanged(): void {
    const now = Date.now();
    this.#hasChanges = true;
    this.#oldestChangeAt ??= now;
    const deadline = this.#oldestChangeAt + LONGEST_WAIT_MS;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.save(), Math.min(QUIET_MS, Math.max(0, deadline - now)));
    this.#timer.unref(); // A waiting timer must not keep a stopping server alive.
  }

  /** Writes now if there is anything to write, after a write that is still running. */
  save(): Promise<void> {
    clearTimeout(this.#timer);
    this.#lastWrite = this.#lastWrite.then(async () => {
      if (!this.#hasChanges) {
        return;
      }
      // Reset before writing: a change that arrives during the write counts as new.
      this.#hasChanges = false;
      this.#oldestChangeAt = null;
      try {
        await this.#options.write();
      } catch (error) {
        this.#options.onError(error);
        this.markChanged();
      }
    });
    return this.#lastWrite;
  }

  /** Resolves when everything is stored, however long the database is away. */
  async saveUntilStored(): Promise<void> {
    await this.save();
    while (this.#hasChanges) {
      await sleep(QUIET_MS, undefined, { ref: false });
      await this.save();
    }
  }
}
