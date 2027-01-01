import { Link } from "react-router";

import { type Entry, fileUrl, folderPageUrl, joinPath, viewPageUrl } from "../files/folder.ts";
import { formatSize, formatTime } from "../files/format.ts";
import { isImage } from "../files/image.ts";
import { OPENED_STATE } from "./ImageView.tsx";

import styles from "./EntryTable.module.css";

/**
 * Renders a folder's entries as a table, where a folder links to its page, an image to its view,
 * and any other file opens its contents in a new tab.
 *
 * @param props - The component props.
 * @param props.folder - The folder's path.
 * @param props.entries - The folder's entries, in the order to show them.
 * @returns A table element.
 */
export default function EntryTable({ folder, entries }: { folder: string; entries: Entry[] }) {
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
        {entries.map((entry) => (
          <tr key={entry.name}>
            <td>
              <EntryName entry={entry} path={joinPath(folder, entry.name)} />
            </td>
            <td>{entry.size !== null && formatSize(entry.size)}</td>
            <td>{entry.modified !== null && formatTime(entry.modified)}</td>
          </tr>
        ))}
      </tbody>
    </table>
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
          <Icon>📁</Icon>
          {entry.name}
        </Link>
      );
    case "file":
      if (isImage(entry.name)) {
        return (
          <Link to={viewPageUrl(path)} state={OPENED_STATE} className={styles.name}>
            <Icon>🖼️</Icon>
            {entry.name}
          </Link>
        );
      }
      return (
        <a href={fileUrl(path)} target="_blank" rel="noreferrer" className={styles.name}>
          <Icon>📄</Icon>
          {entry.name}
        </a>
      );
    case "other":
      return (
        <span className={styles.name} title="This can't be opened">
          <Icon>🚫</Icon>
          {entry.name}
        </span>
      );
  }
}

/**
 * Renders an emoji as a decorative icon, hidden from screen readers.
 *
 * @param props - The component props.
 * @param props.children - The emoji.
 * @returns The icon.
 */
function Icon({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className={styles.icon}>
      {children}
    </span>
  );
}
