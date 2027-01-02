/**
 * A short, human name for a browser from its User-Agent header ("Chrome on Windows"), so the
 * "my devices" list is readable without sending the raw header. Brand names are not translated.
 * Order matters: Edge and Opera also say "Chrome", and Chrome also says "Safari".
 */
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const SYSTEMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Android/, 'Android'],
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

export interface DeviceLabel {
  browser: string | null;
  os: string | null;
}

export function describeDevice(userAgent: string | null | undefined): DeviceLabel {
  const agent = userAgent ?? '';
  const find = (table: ReadonlyArray<readonly [RegExp, string]>): string | null =>
    table.find(([pattern]) => pattern.test(agent))?.[1] ?? null;
  return { browser: find(BROWSERS), os: find(SYSTEMS) };
}
