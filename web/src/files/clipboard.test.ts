import { afterEach, describe, expect, test, vi } from "vitest";

import { canCopyImages, copyImage } from "./clipboard.ts";

/**
 * Replaces the clipboard with a fake one.
 *
 * @returns The PNG images written to it.
 */
function fakeClipboard(): Blob[] {
  const copied: Blob[] = [];
  vi.spyOn(navigator.clipboard, "write").mockImplementation(async (items) => {
    copied.push(...(await Promise.all(items.map((item) => item.getType("image/png")))));
  });
  return copied;
}

/**
 * Makes loading any URL return an image.
 *
 * @param body - The image's contents.
 * @param type - The image's content type.
 */
function serveImage(body: string, type: string): void {
  const response = new Response(body, { headers: { "Content-Type": type } });
  vi.spyOn(window, "fetch").mockResolvedValue(response);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("canCopyImages", () => {
  test("returns whether the page is in a secure context", () => {
    const secure = vi.spyOn(window, "isSecureContext", "get");
    secure.mockReturnValue(true);
    expect(canCopyImages()).toBe(true);
    secure.mockReturnValue(false);
    expect(canCopyImages()).toBe(false);
  });
});

describe("copyImage", () => {
  test("copies a PNG image as is", async () => {
    const copied = fakeClipboard();
    serveImage("png contents", "image/png");
    await copyImage("/a.png");
    expect(await copied[0]?.text()).toBe("png contents");
  });

  test("converts another image to PNG", async () => {
    const copied = fakeClipboard();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>';
    serveImage(svg, "image/svg+xml");
    await copyImage("/a.svg");
    const bitmap = await createImageBitmap(copied[0] ?? new Blob());
    expect([copied[0]?.type, bitmap.width, bitmap.height]).toEqual(["image/png", 3, 2]);
  });

  test("rejects an image that can't be converted", async () => {
    fakeClipboard();
    serveImage("<svg", "image/svg+xml");
    await expect(copyImage("/a.svg")).rejects.toThrow("decoded");
  });

  test("rejects an image that the browser fails to encode", async () => {
    fakeClipboard();
    serveImage('<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>', "image/svg+xml");
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(null);
    });
    await expect(copyImage("/a.svg")).rejects.toThrow("can't be converted");
  });

  test("rejects an image that can't be loaded", async () => {
    fakeClipboard();
    vi.spyOn(window, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
    await expect(copyImage("/a.png")).rejects.toThrow("404");
  });
});
