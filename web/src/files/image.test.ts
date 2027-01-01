import { describe, expect, test } from "vitest";

import { isImage } from "./image.ts";

describe("isImage", () => {
  test.each([
    ["shot.png", true],
    ["Photo.JPG", true],
    ["a.b.webp", true],
    ["notes.md", false],
    ["png", false],
    ["shot.png.txt", false],
  ])("judges %s by its extension", (name, expected) => {
    expect(isImage(name)).toBe(expected);
  });
});
