import { useState } from "react";
import { useMatch } from "react-router";

import Breadcrumbs from "../components/Breadcrumbs.tsx";
import Description from "../components/Description.tsx";
import EntryTable from "../components/EntryTable.tsx";
import ImageView from "../components/ImageView.tsx";
import Loading from "../components/Loading.tsx";
import { type Folder, folderKey, FolderSchema } from "../files/folder.ts";
import { useFolderScroll } from "../files/scroll.ts";
import { useConnected, useSynced } from "../live/index.ts";

const ERROR_DESCRIPTIONS = {
  missing: "This folder doesn't exist.",
  forbidden: "The server isn't allowed to read this folder.",
  failed: "Something went wrong while reading this folder.",
};

/**
 * Renders the folder at the path in the page's URL, following its changes, with one of its images
 * shown in full if the URL is the image's.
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
  const path = (image === undefined ? browsed : viewed.slice(0, -1)).join("/");
  const folder = useSynced(folderKey(path), FolderSchema);
  const connected = useConnected();

  const [lastShown, setLastShown] = useState<{ path: string; folder: Folder }>();
  if (folder !== undefined && (lastShown?.path !== path || lastShown.folder !== folder)) {
    setLastShown({ path, folder });
  } else if (folder === undefined && !connected && lastShown !== undefined) {
    setLastShown(undefined);
  }
  const shown = folder === undefined ? lastShown : { path, folder };
  useFolderScroll(shown?.path);

  return (
    <>
      <Breadcrumbs path={shown?.path ?? path} />
      {folder === undefined && (
        <Loading>
          {connected
            ? "Loading…"
            : "The server can't be reached. This folder will open once it's back."}
        </Loading>
      )}
      {shown && (
        <>
          {!connected && (
            <Description>The server can&apos;t be reached, so this may be outdated.</Description>
          )}
          <FolderContent path={shown.path} folder={shown.folder} />
          {image !== undefined && folder !== undefined && "entries" in folder && (
            <ImageView folder={path} entries={folder.entries} name={image} />
          )}
        </>
      )}
    </>
  );
}

function splitPath(path = ""): string[] {
  return path.split("/").filter(Boolean);
}

/**
 * Renders a folder's entries, or a description of why there are none to show.
 *
 * @param props - The component props.
 * @param props.path - The folder's path.
 * @param props.folder - The folder.
 * @returns The folder's content.
 */
function FolderContent({ path, folder }: { path: string; folder: Folder }) {
  if ("error" in folder) return <Description>{ERROR_DESCRIPTIONS[folder.error]}</Description>;
  if (folder.entries.length === 0) return <Description>This folder is empty.</Description>;
  return <EntryTable key={path} folder={path} entries={folder.entries} />;
}
