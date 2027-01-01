const SIZE_UNITS = ["B", "kB", "MB", "GB", "TB"];

const sizeFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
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
