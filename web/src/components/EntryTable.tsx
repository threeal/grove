import { type CSSProperties, Fragment, useMemo, useState } from "react";
import { Link } from "react-router";

import {
  type Entry,
  fileUrl,
  folderKey,
  folderPageUrl,
  FolderSchema,
  joinPath,
  viewPageUrl,
} from "../files/folder.ts";
import { formatSize } from "../files/format.ts";
import { visibleEntries } from "../files/hidden.ts";
import { isImage } from "../files/image.ts";
import { type Row, updateRows } from "../files/rows.ts";
import { useSynced } from "../live/index.ts";
import EntryIcon from "./EntryIcon.tsx";
import FolderStatus from "./FolderStatus.tsx";
import type { OpenedState } from "./ImageView.tsx";
import ModifiedTime from "./ModifiedTime.tsx";

import styles from "./EntryTable.module.css";

/** What the rows of a table share, whichever folder they're in. */
interface Tree {
  /** The path of the folder that the table is of. */
  root: string;
  /** The paths of the expanded folders. */
  expanded: ReadonlySet<string>;
  /** Expands the folder at a path, or collapses it if it's expanded. */
  onToggle: (path: string) => void;
  /** Whether hidden entries are shown. */
  showHidden: boolean;
}

/**
 * Renders a folder's entries as a table, where a folder links to its page, an image to its view,
 * and any other file opens its contents in a new tab. A folder can also be expanded to show its own
 * entries under it.
 *
 * Entries that are added, changed, or removed while the table is shown stand out for a moment.
 *
 * @param props - The component props.
 * @param props.folder - The folder's path.
 * @param props.entries - The folder's entries, in the order to show them.
 * @param props.expanded - The paths of the expanded folders.
 * @param props.onToggle - Called with the path of a folder to expand, or to collapse if it's
 *   expanded.
 * @param props.showHidden - Whether to show hidden entries.
 * @returns A table element.
 */
export default function EntryTable({
  folder,
  entries,
  expanded,
  onToggle,
  showHidden,
}: {
  folder: string;
  entries: Entry[];
  expanded: ReadonlySet<string>;
  onToggle: (path: string) => void;
  showHidden: boolean;
}) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Size</th>
          <th scope="col">Modified</th>
        </tr>
      </thead>
      <tbody>
        <EntryRows
          folder={folder}
          entries={entries}
          depth={0}
          tree={{ root: folder, expanded, onToggle, showHidden }}
        />
      </tbody>
    </table>
  );
}

/**
 * Renders a folder's entries as table rows, each followed by its own entries if it's an expanded
 * folder.
 *
 * @param props - The component props.
 * @param props.folder - The folder's path.
 * @param props.entries - The folder's entries, in the order to show them.
 * @param props.depth - How many folders deep the entries are in the table.
 * @param props.tree - What the table's rows share.
 * @returns The table rows.
 */
function EntryRows({
  folder,
  entries,
  depth,
  tree,
}: {
  folder: string;
  entries: Entry[];
  depth: number;
  tree: Tree;
}) {
  const visible = useMemo(
    () => visibleEntries(entries, tree.showHidden),
    [entries, tree.showHidden],
  );
  const [shown, setShown] = useState(() => ({
    entries: visible,
    rows: visible.map((entry): Row => ({ entry, change: "none" })),
  }));
  if (shown.entries !== visible) {
    setShown({ entries: visible, rows: updateRows(shown.rows, visible) });
  }

  const removeRow = (row: Row) => {
    setShown((current) => ({ ...current, rows: current.rows.filter((other) => other !== row) }));
  };

  return shown.rows.map((row) => {
    const path = joinPath(folder, row.entry.name);
    const isExpanded =
      row.entry.kind === "folder" && row.change !== "removed" && tree.expanded.has(path);
    return (
      <Fragment key={row.entry.name}>
        <EntryRow
          row={row}
          path={path}
          depth={depth}
          tree={tree}
          onDisappear={() => {
            removeRow(row);
          }}
        />
        {isExpanded && <ExpandedFolder path={path} depth={depth + 1} tree={tree} />}
      </Fragment>
    );
  });
}

/**
 * Renders the entries of an expanded folder as table rows, following its changes, or a row that
 * describes why there are none to show.
 *
 * @param props - The component props.
 * @param props.path - The folder's path.
 * @param props.depth - How many folders deep the folder's entries are in the table.
 * @param props.tree - What the table's rows share.
 * @returns The table rows.
 */
function ExpandedFolder({ path, depth, tree }: { path: string; depth: number; tree: Tree }) {
  const folder = useSynced(folderKey(path), FolderSchema);
  if (
    folder !== undefined &&
    "entries" in folder &&
    visibleEntries(folder.entries, tree.showHidden).length > 0
  ) {
    return <EntryRows folder={path} entries={folder.entries} depth={depth} tree={tree} />;
  }
  return (
    <tr className={styles.status}>
      <td colSpan={3} style={indent(depth)}>
        <FolderStatus folder={folder} showHidden={tree.showHidden} />
      </td>
    </tr>
  );
}

/**
 * Creates the style that indents a table cell.
 *
 * @param depth - How many folders deep the cell's entry is in the table.
 * @returns The style.
 */
function indent(depth: number): CSSProperties & { "--depth": number } {
  return { "--depth": depth };
}

/**
 * Renders an entry's table row.
 *
 * @param props - The component props.
 * @param props.row - The row.
 * @param props.path - The path of the row's entry.
 * @param props.depth - How many folders deep the entry is in the table.
 * @param props.tree - What the table's rows share.
 * @param props.onDisappear - Called once the row of a removed entry has disappeared.
 * @returns A table row element.
 */
function EntryRow({
  row: { entry, change },
  path,
  depth,
  tree,
  onDisappear,
}: {
  row: Row;
  path: string;
  depth: number;
  tree: Tree;
  onDisappear: () => void;
}) {
  // Shows the details anew when they change, so that they stand out again each time.
  const version = `${entry.size} ${entry.modified}`;
  const isRemoved = change === "removed";
  return (
    <tr
      className={styles[change]}
      inert={isRemoved}
      onAnimationEnd={isRemoved ? onDisappear : undefined}
    >
      <td style={indent(depth)}>
        <div className={styles.entry}>
          {entry.kind === "folder" && (
            <button
              type="button"
              aria-expanded={tree.expanded.has(path)}
              aria-label={`Contents of ${entry.name}`}
              className={styles.toggle}
              onClick={() => {
                tree.onToggle(path);
              }}
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className={styles.arrow}>
                <path d="M6 3.5 10.5 8 6 12.5" />
              </svg>
            </button>
          )}
          <EntryName entry={entry} path={path} root={tree.root} />
        </div>
      </td>
      <td key={`size ${version}`}>{entry.size !== null && formatSize(entry.size)}</td>
      <td key={`modified ${version}`}>
        {entry.modified !== null && <ModifiedTime millis={entry.modified} />}
      </td>
    </tr>
  );
}

/**
 * Renders an entry's name, as a link if the entry can be opened.
 *
 * @param props - The component props.
 * @param props.entry - The entry.
 * @param props.path - The entry's path.
 * @param props.root - The path of the folder that the table is of.
 * @returns The entry's name.
 */
function EntryName({ entry, path, root }: { entry: Entry; path: string; root: string }) {
  switch (entry.kind) {
    case "folder":
      return (
        <Link to={folderPageUrl(path)} className={styles.name}>
          <EntryIcon shape="folder" />
          {entry.name}
        </Link>
      );
    case "file":
      if (isImage(entry.name)) {
        const state: OpenedState = { openedFrom: root };
        return (
          <Link to={viewPageUrl(path)} state={state} className={styles.name}>
            <EntryIcon shape="image" />
            {entry.name}
          </Link>
        );
      }
      return (
        <a href={fileUrl(path)} target="_blank" rel="noreferrer" className={styles.name}>
          <EntryIcon shape="file" />
          {entry.name}
        </a>
      );
    case "other":
      return (
        <span className={styles.name} title="This can't be opened">
          <EntryIcon shape="other" />
          {entry.name}
        </span>
      );
  }
}
