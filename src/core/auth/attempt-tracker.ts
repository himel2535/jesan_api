import { Injectable } from '@nestjs/common';

interface Entry {
  count: number;
  /** End of the counting window, or (once locked) the end of the lock. */
  until: number;
  locked: boolean;
}

const MAX_ENTRIES = 20_000;

/**
 * Counts failures per key in memory (one API instance; see DECISIONS.md). A key
 * reaching `limit` failures inside `windowMs` is locked for `lockMs`.
 */
@Injectable()
export class AttemptTracker {
  private readonly entries = new Map<string, Entry>();

  isLocked(key: string, now = Date.now()): boolean {
    const entry = this.entries.get(key);
    return entry !== undefined && entry.locked && entry.until > now;
  }

  /** Returns true only on the failure that causes the lock. */
  fail(
    key: string,
    rule: { limit: number; windowMs: number; lockMs: number },
    now = Date.now(),
  ): boolean {
    let entry = this.entries.get(key);
    if (!entry || entry.until <= now) {
      this.purge(now);
      entry = { count: 0, until: now + rule.windowMs, locked: false };
      this.entries.set(key, entry);
    }
    if (entry.locked) {
      return false;
    }
    entry.count += 1;
    if (entry.count >= rule.limit) {
      entry.locked = true;
      entry.until = now + rule.lockMs;
      return true;
    }
    return false;
  }

  clear(key: string): void {
    this.entries.delete(key);
  }

  /** Forgets every key that starts with this prefix (an owner reset a password). */
  clearPrefix(prefix: string): void {
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }

  private purge(now: number): void {
    if (this.entries.size < MAX_ENTRIES) {
      return;
    }
    for (const [key, entry] of this.entries) {
      if (entry.until <= now) {
        this.entries.delete(key);
      }
    }
    if (this.entries.size >= MAX_ENTRIES) {
      this.entries.clear();
    }
  }
}
