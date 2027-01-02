import { useState } from "react";

import type { Entry } from "./folder.ts";

/** Where the browser remembers whether to show hidden entries. */
const STORAGE_KEY = "show-hidden";

/**
 * Returns the entries to show in a listing.
 *
 * @param entries - The listing's entries.
 * @param showHidden - Whether to include the hidden ones, whose names start with a dot.
 * @returns The entries to show, in the same order.
 */
export function visibleEntries(entries: Entry[], showHidden: boolean): Entry[] {
  return showHidden ? entries : entries.filter((entry) => !entry.name.startsWith("."));
}

/**
 * Returns whether to show hidden entries, as last chosen in this browser, and a function to change
 * it.
 *
 * @returns Whether to show hidden entries, and a function that sets and remembers it.
 */
export function useShowHidden(): [boolean, (showHidden: boolean) => void] {
  const [showHidden, setShowHidden] = useState(() => localStorage.getItem(STORAGE_KEY) === "true");
  const choose = (chosen: boolean) => {
    localStorage.setItem(STORAGE_KEY, String(chosen));
    setShowHidden(chosen);
  };
  return [showHidden, choose];
}
