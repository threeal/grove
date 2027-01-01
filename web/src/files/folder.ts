import * as v from "valibot";

/** The schema of an entry in a folder. */
const EntrySchema = v.object({
  /** The entry's file name. */
  name: v.string(),
  /** What the entry is, with `"other"` for anything that can't be opened. */
  kind: v.picklist(["folder", "file", "other"]),
  /** The size in bytes, only for a file. */
  size: v.nullable(v.number()),
  /** When it was last modified, in milliseconds since the Unix epoch, if known. */
  modified: v.nullable(v.number()),
});

/** An entry in a folder. */
export type Entry = v.InferOutput<typeof EntrySchema>;

/**
 * The schema of a folder as synced by the server: its entries, or why they can't be listed. The
 * entries come out with folders first, then sorted by name.
 */
export const FolderSchema = v.union([
  v.object({
    entries: v.pipe(
      v.array(EntrySchema),
      v.transform((entries) => entries.toSorted(compareEntries)),
    ),
  }),
  v.object({ error: v.picklist(["missing", "forbidden", "failed"]) }),
]);

/** A folder's entries, or why they can't be listed. */
export type Folder = v.InferOutput<typeof FolderSchema>;

const collator = new Intl.Collator(undefined, { numeric: true });

function compareEntries(a: Entry, b: Entry): number {
  const foldersFirst = Number(b.kind === "folder") - Number(a.kind === "folder");
  return foldersFirst || collator.compare(a.name, b.name);
}

/**
 * Returns the key of a folder's synced object.
 *
 * @param path - The folder's path, relative to the served folder and empty for the served folder
 *   itself.
 * @returns The synced object's key.
 */
export function folderKey(path: string): string {
  return `folder:${path}`;
}

/**
 * Returns the path of an entry in a folder.
 *
 * @param folder - The folder's path.
 * @param name - The entry's file name.
 * @returns The entry's path.
 */
export function joinPath(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

/**
 * Returns the URL of the page that shows a folder.
 *
 * @param path - The folder's path.
 * @returns The page's URL.
 */
export function folderPageUrl(path: string): string {
  return path === "" ? "/" : `/browse/${encodePath(path)}`;
}

/**
 * Returns the URL of the page that shows an image in full over its folder.
 *
 * @param path - The image's path.
 * @returns The page's URL.
 */
export function viewPageUrl(path: string): string {
  return `/view/${encodePath(path)}`;
}

/**
 * Returns the URL of a file's contents.
 *
 * @param path - The file's path.
 * @returns The URL of its contents.
 */
export function fileUrl(path: string): string {
  return `/api/files/${encodePath(path)}`;
}

function encodePath(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}
