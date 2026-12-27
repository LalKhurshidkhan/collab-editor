interface Counter {
  attempts: number;
  resetsAt: number;
}

/**
 * Allows a number of attempts per key in a fixed time window. It lives in memory,
 * which is enough for one server process.
 *
 * An attempt is counted before the password is checked and given back if the
 * login succeeds. Counting afterwards would let an attacker send hundreds of
 * guesses at the same moment, all of them before the first failure is recorded.
 */
export class AttemptLimiter {
  readonly #counters = new Map<string, Counter>();
  readonly #limit: number;
  readonly #windowMs: number;
  #nextCleanup = 0;

  constructor({ limit, windowMs }: { limit: number; windowMs: number }) {
    this.#limit = limit;
    this.#windowMs = windowMs;
  }

  /** Uses up one attempt. Returns false when there are none left. */
  take(key: string): boolean {
    const now = Date.now();
    this.#removeExpired(now);

    const counter = this.#counters.get(key);
    if (!counter || counter.resetsAt <= now) {
      this.#counters.set(key, { attempts: 1, resetsAt: now + this.#windowMs });
      return true;
    }
    if (counter.attempts >= this.#limit) {
      return false;
    }
    counter.attempts += 1;
    return true;
  }

  /** Returns an attempt that turned out to be a successful one. */
  giveBack(key: string): void {
    const counter = this.#counters.get(key);
    if (counter && counter.attempts > 0) {
      counter.attempts -= 1;
    }
  }

  /** Keeps memory bounded by dropping old counters, at most once per window. */
  #removeExpired(now: number): void {
    if (now < this.#nextCleanup) {
      return;
    }
    this.#nextCleanup = now + this.#windowMs;
    for (const [key, counter] of this.#counters) {
      if (counter.resetsAt <= now) {
        this.#counters.delete(key);
      }
    }
  }
}
