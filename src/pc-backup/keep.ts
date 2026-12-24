export const KEEP_DAYS = 30;
export const KEEP_MONTHS = 12;

/** One saved backup: its folder, and the files this program put in it. */
export interface SavedBackup {
  folder: string;
  /** ISO moment it was finished. */
  savedAt: string;
  /** The day it was taken on this computer, `YYYY-MM-DD`. */
  day: string;
  files: string[];
}

/**
 * The backups that may go. Kept: the newest of each of the last 30 days that have one, and the
 * newest of each of the last 12 months that have one. Days are counted by backups, not by the
 * calendar, so a computer left off for months never loses what it has.
 */
export function expired(saved: readonly SavedBackup[]): SavedBackup[] {
  const newestFirst = [...saved].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const keep = new Set<SavedBackup>();
  const newestOf = (part: (backup: SavedBackup) => string, limit: number) => {
    const seen = new Set<string>();
    for (const backup of newestFirst) {
      const key = part(backup);
      if (seen.has(key)) continue;
      if (seen.size === limit) break;
      seen.add(key);
      keep.add(backup);
    }
  };
  newestOf((backup) => backup.day, KEEP_DAYS);
  newestOf((backup) => backup.day.slice(0, 7), KEEP_MONTHS);
  return newestFirst.filter((backup) => !keep.has(backup));
}
