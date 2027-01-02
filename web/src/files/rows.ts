import type { Entry } from "./folder.ts";

/** An entry in a shown listing, with what last happened to it while it was shown. */
export interface Row {
  entry: Entry;
  /** A removed entry stays in the listing until it has disappeared. */
  change: "none" | "added" | "changed" | "removed";
}

/**
 * Updates the rows of a listing to its current entries, marking the ones that differ.
 *
 * @param rows - The rows shown so far.
 * @param entries - The current entries, in the order to show them.
 * @returns A row for each current entry, and for each removed one where it was before.
 */
export function updateRows(rows: Row[], entries: Entry[]): Row[] {
  const shown = new Map(rows.map((row) => [row.entry.name, row]));
  const names = new Set(entries.map((entry) => entry.name));

  // The removed rows, by the name of the remaining entry that each comes after.
  const removed = new Map<string | undefined, Row[]>();
  let previous: string | undefined;
  for (const { entry } of rows) {
    if (names.has(entry.name)) {
      previous = entry.name;
    } else {
      removed.set(previous, [...(removed.get(previous) ?? []), { entry, change: "removed" }]);
    }
  }

  const updated = entries.flatMap((entry) => [
    { entry, change: changeOf(shown.get(entry.name), entry) },
    ...(removed.get(entry.name) ?? []),
  ]);
  return [...(removed.get(undefined) ?? []), ...updated];
}

function changeOf(row: Row | undefined, entry: Entry): Row["change"] {
  if (row === undefined || row.change === "removed") return "added";
  const { kind, size, modified } = row.entry;
  const same = kind === entry.kind && size === entry.size && modified === entry.modified;
  return same ? row.change : "changed";
}
