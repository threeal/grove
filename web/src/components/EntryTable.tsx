import { useState } from "react";
import { Link } from "react-router";

import { type Entry, fileUrl, folderPageUrl, joinPath, viewPageUrl } from "../files/folder.ts";
import { formatSize } from "../files/format.ts";
import { isImage } from "../files/image.ts";
import { type Row, updateRows } from "../files/rows.ts";
import EntryIcon from "./EntryIcon.tsx";
import { OPENED_STATE } from "./ImageView.tsx";
import ModifiedTime from "./ModifiedTime.tsx";

import styles from "./EntryTable.module.css";

/**
 * Renders a folder's entries as a table, where a folder links to its page, an image to its view,
 * and any other file opens its contents in a new tab.
 *
 * Entries that are added, changed, or removed while the table is shown stand out for a moment.
 *
 * @param props - The component props.
 * @param props.folder - The folder's path.
 * @param props.entries - The folder's entries, in the order to show them.
 * @returns A table element.
 */
export default function EntryTable({ folder, entries }: { folder: string; entries: Entry[] }) {
  const [shown, setShown] = useState(() => ({
    entries,
    rows: entries.map((entry): Row => ({ entry, change: "none" })),
  }));
  if (shown.entries !== entries) setShown({ entries, rows: updateRows(shown.rows, entries) });

  const removeRow = (row: Row) => {
    setShown((current) => ({ ...current, rows: current.rows.filter((other) => other !== row) }));
  };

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
        {shown.rows.map((row) => (
          <EntryRow
            key={row.entry.name}
            row={row}
            path={joinPath(folder, row.entry.name)}
            onDisappear={() => {
              removeRow(row);
            }}
          />
        ))}
      </tbody>
    </table>
  );
}

/**
 * Renders a row of the table.
 *
 * @param props - The component props.
 * @param props.row - The row.
 * @param props.path - The path of the row's entry.
 * @param props.onDisappear - Called once the row of a removed entry has disappeared.
 * @returns A table row element.
 */
function EntryRow({
  row: { entry, change },
  path,
  onDisappear,
}: {
  row: Row;
  path: string;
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
      <td>
        <EntryName entry={entry} path={path} />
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
 * @returns The entry's name.
 */
function EntryName({ entry, path }: { entry: Entry; path: string }) {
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
        return (
          <Link to={viewPageUrl(path)} state={OPENED_STATE} className={styles.name}>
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
