import { useState } from "react";
import { Link } from "react-router";

import { canCopyImages, copyImage } from "../files/clipboard.ts";
import { type Entry, fileUrl, folderPageUrl, joinPath } from "../files/folder.ts";
import { formatSize, formatTime } from "../files/format.ts";
import { isImage } from "../files/image.ts";
import Button from "./Button.tsx";
import Toast from "./Toast.tsx";

import styles from "./EntryTable.module.css";

/** The last copied image: its file name, and how copying it went. */
interface Copy {
  name: string;
  status: "copying" | "copied" | "failed" | "unavailable";
}

const COPY_LABELS: Record<Copy["status"], string> = {
  copying: "Copying…",
  copied: "Copied",
  failed: "Copy",
  unavailable: "Copy",
};

/**
 * Renders a folder's entries as a table, where a folder links to its page and a file opens its
 * contents in a new tab. Images can be copied to the clipboard.
 *
 * @param props - The component props.
 * @param props.folder - The folder's path.
 * @param props.entries - The folder's entries, in the order to show them.
 * @returns A table element.
 */
export default function EntryTable({ folder, entries }: { folder: string; entries: Entry[] }) {
  const [copy, setCopy] = useState<Copy>();

  const copyEntry = async (name: string) => {
    if (!canCopyImages()) {
      setCopy({ name, status: "unavailable" });
      return;
    }
    const started: Copy = { name, status: "copying" };
    setCopy(started);
    let status: Copy["status"] = "copied";
    try {
      await copyImage(fileUrl(joinPath(folder, name)));
    } catch {
      status = "failed";
    }
    // Another image may have been copied in the meantime.
    setCopy((current) => (current === started ? { name, status } : current));
  };

  return (
    <>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Size</th>
            <th scope="col">Modified</th>
            <th scope="col" aria-label="Actions" />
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
              <td>
                {entry.kind === "file" && isImage(entry.name) && (
                  <Button
                    title={`Copy ${entry.name} to the clipboard`}
                    onClick={() => {
                      void copyEntry(entry.name);
                    }}
                  >
                    {copy?.name === entry.name ? COPY_LABELS[copy.status] : "Copy"}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {copy?.status === "failed" && (
        <Toast
          onDismiss={() => {
            setCopy(undefined);
          }}
        >{`${copy.name} can't be copied.`}</Toast>
      )}
      {copy?.status === "unavailable" && (
        <Toast
          onDismiss={() => {
            setCopy(undefined);
          }}
        >
          Browsers only let pages copy images on localhost or over HTTPS. Open the image, then
          right-click it to copy it.
        </Toast>
      )}
    </>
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
