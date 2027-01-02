const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const SIZE_UNITS = ["B", "kB", "MB", "GB", "TB"];

const sizeFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const relativeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Formats a file size for display, such as `1.5 MB`.
 *
 * @param bytes - The size in bytes.
 * @returns The size in the largest unit that fits it.
 */
export function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < SIZE_UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${sizeFormat.format(value)} ${SIZE_UNITS[unit]}`;
}

/**
 * Formats a time for display, in the user's own locale and time zone.
 *
 * @param millis - The time in milliseconds since the Unix epoch.
 * @returns The date and time.
 */
export function formatTime(millis: number): string {
  return timeFormat.format(millis);
}

/**
 * Formats a time for display by how long ago it was, such as `5 minutes ago`, or by its date if
 * that's a week or more ago.
 *
 * @param millis - The time in milliseconds since the Unix epoch.
 * @param now - The current time in milliseconds since the Unix epoch.
 * @returns How long ago the time was, or its date.
 */
export function formatRelativeTime(millis: number, now: number): string {
  const elapsed = now - millis;
  // The current time may be slightly behind, and so may this machine's clock.
  if (Math.abs(elapsed) < MINUTE) return "just now";
  if (elapsed < 0) return dateFormat.format(millis);
  if (elapsed < HOUR) return relativeFormat.format(-Math.floor(elapsed / MINUTE), "minute");
  if (elapsed < DAY) return relativeFormat.format(-Math.floor(elapsed / HOUR), "hour");
  // Rounded, since a day is an hour longer or shorter when daylight saving time changes.
  const days = Math.round((startOfDay(now) - startOfDay(millis)) / DAY);
  return days < 7 ? relativeFormat.format(-days, "day") : dateFormat.format(millis);
}

function startOfDay(millis: number): number {
  return new Date(millis).setHours(0, 0, 0, 0);
}
