import { describe, expect, test } from "vitest";

import { formatSize, formatTime } from "./format.ts";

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
