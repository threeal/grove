import { useParams } from "react-router";

import Breadcrumbs from "../components/Breadcrumbs.tsx";
import Description from "../components/Description.tsx";
import EntryTable from "../components/EntryTable.tsx";
import Loading from "../components/Loading.tsx";
import { type Folder, folderKey, FolderSchema } from "../files/folder.ts";
import { useConnected, useSynced } from "../live/index.ts";

const ERROR_DESCRIPTIONS = {
  missing: "This folder doesn't exist.",
  forbidden: "The server isn't allowed to read this folder.",
  failed: "Something went wrong while reading this folder.",
};

/**
 * Renders the folder at the path in the page's URL, following its changes.
 *
 * @returns The folder page content.
 */
export default function FolderPage() {
  const { "*": splat = "" } = useParams();
  const path = splat.split("/").filter(Boolean).join("/");
  const folder = useSynced(folderKey(path), FolderSchema);
  const connected = useConnected();
  return (
    <>
      <Breadcrumbs path={path} />
      {folder === undefined ? (
        <Loading />
      ) : (
        <>
          {!connected && (
            <Description>The server can&apos;t be reached, so this may be outdated.</Description>
          )}
          <FolderContent path={path} folder={folder} />
        </>
      )}
    </>
  );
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
  return <EntryTable folder={path} entries={folder.entries} />;
}
