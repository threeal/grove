import { describe, expect, test } from "vitest";

import { formatRelativeTime, formatSize, formatTime } from "./format.ts";

describe("formatSize", () => {
  test.each([
    [0, "0 B"],
    [999, "999 B"],
    [1000, "1 kB"],
    [1_540_000, "1.5 MB"],
    [2_000_000_000_000_000, "2,000 TB"],
  ])("formats %i bytes", (bytes, formatted) => {
    expect(formatSize(bytes)).toBe(formatted);
  });
});

describe("formatTime", () => {
  test("formats the date and time", () => {
    expect(formatTime(new Date(2027, 0, 2, 15, 4).getTime())).toContain("2027");
  });
});

describe("formatRelativeTime", () => {
  const now = new Date(2027, 0, 20, 12).getTime();

  test.each([
    [new Date(2027, 0, 20, 12, 0, 30), "just now"],
    [new Date(2027, 0, 20, 11, 59, 30), "just now"],
    [new Date(2027, 0, 20, 11, 55), "5 minutes ago"],
    [new Date(2027, 0, 19, 13), "23 hours ago"],
    [new Date(2027, 0, 19, 11), "yesterday"],
    [new Date(2027, 0, 14, 23), "6 days ago"],
  ])("formats %s", (time, formatted) => {
    expect(formatRelativeTime(time.getTime(), now)).toBe(formatted);
  });

  test.each([new Date(2027, 0, 13, 23), new Date(2027, 0, 21)])(
    "formats the date of %s",
    (time) => {
      expect(formatRelativeTime(time.getTime(), now)).toContain("2027");
    },
  );
});
