import { useState } from "react";
import { useLocation, useMatch } from "react-router";
import * as v from "valibot";

import Breadcrumbs from "../components/Breadcrumbs.tsx";
import Description from "../components/Description.tsx";
import EntryTable from "../components/EntryTable.tsx";
import FolderStatus from "../components/FolderStatus.tsx";
import ImageView, { OpenedStateSchema } from "../components/ImageView.tsx";
import Switch from "../components/Switch.tsx";
import { type Folder, folderKey, FolderSchema } from "../files/folder.ts";
import { useShowHidden, visibleEntries } from "../files/hidden.ts";
import { useFolderScroll } from "../files/scroll.ts";
import { useConnected, useSynced } from "../live/index.ts";

import styles from "./FolderPage.module.css";

/**
 * Renders the folder at the path in the page's URL, following its changes, or if the URL is an
 * image's, the image over the folder that it was opened from.
 *
 * While the folder is loading, the one shown before it stays, unless the server can't be reached,
 * since there's no telling when it will load then.
 *
 * @returns The folder page content.
 */
export default function FolderPage() {
  const browsed = splitPath(useMatch("/browse/*")?.params["*"]);
  const viewed = splitPath(useMatch("/view/*")?.params["*"]);
  const image = viewed.at(-1);
  const imageFolder = viewed.slice(0, -1).join("/");
  const { state } = useLocation();

  let path = browsed.join("/");
  // An image can be opened from a folder further up, in which the image's folder is expanded.
  if (image !== undefined) path = v.is(OpenedStateSchema, state) ? state.openedFrom : imageFolder;

  const folder = useSynced(folderKey(path), FolderSchema);
  const images = useSynced(folderKey(image === undefined ? path : imageFolder), FolderSchema);
  const connected = useConnected();

  const [lastShown, setLastShown] = useState<{ path: string; folder: Folder }>();
  if (folder !== undefined && (lastShown?.path !== path || lastShown.folder !== folder)) {
    setLastShown({ path, folder });
  } else if (folder === undefined && !connected && lastShown !== undefined) {
    setLastShown(undefined);
  }
  const shown = folder === undefined ? lastShown : { path, folder };
  useFolderScroll(shown?.path);

  // Kept while moving between folders, so that going back shows them as they were.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (toggled: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(toggled)) next.add(toggled);
      return next;
    });
  };

  const [showHidden, setShowHidden] = useShowHidden();

  return (
    <>
      <header className={styles.header}>
        <Breadcrumbs path={shown?.path ?? path} />
        <Switch label="Show hidden files" checked={showHidden} onChange={setShowHidden} />
      </header>
      {folder === undefined && <FolderStatus folder={folder} showHidden={showHidden} />}
      {shown && (
        <>
          {!connected && (
            <Description>The server can&apos;t be reached, so this may be outdated.</Description>
          )}
          <FolderStatus folder={shown.folder} showHidden={showHidden} />
          {"entries" in shown.folder &&
            visibleEntries(shown.folder.entries, showHidden).length > 0 && (
              <EntryTable
                key={shown.path}
                folder={shown.path}
                entries={shown.folder.entries}
                expanded={expanded}
                onToggle={toggle}
                showHidden={showHidden}
              />
            )}
          {image !== undefined && images !== undefined && "entries" in images && (
            <ImageView folder={imageFolder} entries={images.entries} name={image} />
          )}
        </>
      )}
    </>
  );
}

function splitPath(path = ""): string[] {
  return path.split("/").filter(Boolean);
}
