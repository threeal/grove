import * as v from "valibot";
import { describe, expect, test } from "vitest";

import {
  type Entry,
  fileUrl,
  folderKey,
  folderPageUrl,
  FolderSchema,
  joinPath,
  viewPageUrl,
} from "./folder.ts";

function entry(name: string, kind: Entry["kind"]): Entry {
  return { name, kind, size: null, modified: null };
}

describe("FolderSchema", () => {
  test("sorts entries by name with folders first", () => {
    const entries = [
      entry("image10.png", "file"),
      entry("image2.png", "file"),
      entry("socket", "other"),
      entry("v1.2", "folder"),
      entry(".screenshots", "folder"),
    ];
    expect(v.parse(FolderSchema, { entries })).toEqual({
      entries: [
        entry(".screenshots", "folder"),
        entry("v1.2", "folder"),
        entry("image2.png", "file"),
        entry("image10.png", "file"),
        entry("socket", "other"),
      ],
    });
  });

  test("accepts why a folder can't be listed", () => {
    expect(v.parse(FolderSchema, { error: "missing" })).toEqual({ error: "missing" });
  });
});

describe("folderKey", () => {
  test("returns the key of a folder's synced object", () => {
    expect(folderKey("")).toBe("folder:");
    expect(folderKey("my files/v1.2")).toBe("folder:my files/v1.2");
  });
});

describe("joinPath", () => {
  test("joins a name to a folder's path", () => {
    expect(joinPath("", "a")).toBe("a");
    expect(joinPath("a/b", "c")).toBe("a/b/c");
  });
});

describe("folderPageUrl", () => {
  test("returns the URL of a folder's page", () => {
    expect(folderPageUrl("")).toBe("/");
    expect(folderPageUrl("my files/v1.2")).toBe("/browse/my%20files/v1.2");
  });
});

describe("viewPageUrl", () => {
  test("returns the URL of an image's page", () => {
    expect(viewPageUrl("my files/a.png")).toBe("/view/my%20files/a.png");
  });
});

describe("fileUrl", () => {
  test("returns the URL of a file's contents", () => {
    expect(fileUrl("a/what?#.png")).toBe("/api/files/a/what%3F%23.png");
  });
});
