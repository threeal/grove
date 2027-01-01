import { Link } from "react-router";

import { folderPageUrl } from "../files/folder.ts";

import styles from "./Breadcrumbs.module.css";

/**
 * Renders a folder's path, with a link to each folder above it.
 *
 * @param props - The component props.
 * @param props.path - The folder's path.
 * @returns A navigation element.
 */
export default function Breadcrumbs({ path }: { path: string }) {
  const names = path === "" ? [] : path.split("/");
  const folders = [
    { name: "Home", path: "" },
    ...names.map((name, index) => ({ name, path: names.slice(0, index + 1).join("/") })),
  ];
  return (
    <nav aria-label="Path">
      <ol className={styles.list}>
        {folders.map((folder) => (
          <li key={folder.path} className={styles.item}>
            {folder.path === path ? (
              <span aria-current="page">{folder.name}</span>
            ) : (
              <Link to={folderPageUrl(folder.path)}>{folder.name}</Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
