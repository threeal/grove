import { describe, expect, test } from "vitest";

import type { Entry } from "./folder.ts";
import { type Row, updateRows } from "./rows.ts";

/**
 * Creates the entries of files.
 *
 * @param names - The files' names.
 * @param size - The files' size.
 * @returns The entries.
 */
function files(names: string[], size = 1): Entry[] {
  return names.map((name) => ({ name, kind: "file", size, modified: 1 }));
}

/**
 * Creates the rows of files that nothing has happened to.
 *
 * @param names - The files' names.
 * @returns The rows.
 */
function rows(names: string[]): Row[] {
  return files(names).map((entry) => ({ entry, change: "none" }));
}

/**
 * Describes rows for comparing them.
 *
 * @param described - The rows.
 * @returns Each row's name and change.
 */
function describeRows(described: Row[]): string[] {
  return described.map(({ entry, change }) => `${entry.name} ${change}`);
}

describe("updateRows", () => {
  test("marks added entries", () => {
    const updated = updateRows(rows(["b"]), files(["a", "b", "c"]));
    expect(describeRows(updated)).toEqual(["a added", "b none", "c added"]);
  });

  test("keeps removed entries where they were", () => {
    const updated = updateRows(rows(["a", "b", "c", "d", "e"]), files(["b", "e"]));
    expect(describeRows(updated)).toEqual([
      "a removed",
      "b none",
      "c removed",
      "d removed",
      "e none",
    ]);
  });

  test("marks an entry that comes back as added", () => {
    const removed = updateRows(rows(["a"]), []);
    expect(describeRows(updateRows(removed, files(["a"])))).toEqual(["a added"]);
  });

  test("marks changed entries until they change again", () => {
    const changed = updateRows(rows(["a"]), files(["a"], 2));
    expect(describeRows(changed)).toEqual(["a changed"]);
    expect(describeRows(updateRows(changed, files(["a"], 2)))).toEqual(["a changed"]);
  });
});
