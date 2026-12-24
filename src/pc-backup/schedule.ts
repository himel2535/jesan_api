export const DEFAULT_TIME = '21:00';

/** "21:00", "9:05": hours and minutes on this computer's own clock. */
export function parseTime(text: string): { hours: number; minutes: number } | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
  return match ? { hours: Number(match[1]), minutes: Number(match[2]) } : null;
}

/**
 * Whether a backup is owed: none was saved since the last time the chosen hour passed. The system
 * asks every half hour, so a computer that was off or offline at that hour catches up by itself.
 */
export function isDue(now: Date, lastSavedAt: Date | null, time: string): boolean {
  const { hours, minutes } = parseTime(time) ?? { hours: 21, minutes: 0 };
  const slot = new Date(now);
  slot.setHours(hours, minutes, 0, 0);
  if (slot > now) slot.setDate(slot.getDate() - 1);
  // A date ahead of the clock means the clock was wrong once: never wait for it to come true.
  return !lastSavedAt || lastSavedAt < slot || lastSavedAt > now;
}
