import type { Folder } from "../files/folder.ts";
import { visibleEntries } from "../files/hidden.ts";
import { useConnected } from "../live/index.ts";
import Description from "./Description.tsx";
import Loading from "./Loading.tsx";

const ERROR_DESCRIPTIONS = {
  missing: "This folder doesn't exist.",
  forbidden: "The server isn't allowed to read this folder.",
  failed: "Something went wrong while reading this folder.",
};

/**
 * Renders a description of why a folder has no entries to show.
 *
 * @param props - The component props.
 * @param props.folder - The folder, or `undefined` if it hasn't been loaded.
 * @param props.showHidden - Whether hidden entries are shown.
 * @returns The description, or `null` if the folder has entries to show.
 */
export default function FolderStatus({
  folder,
  showHidden,
}: {
  folder: Folder | undefined;
  showHidden: boolean;
}) {
  const connected = useConnected();
  if (folder === undefined) {
    return (
      <Loading>
        {connected
          ? "Loading…"
          : "The server can't be reached. This folder will open once it's back."}
      </Loading>
    );
  }
  if ("error" in folder) return <Description>{ERROR_DESCRIPTIONS[folder.error]}</Description>;
  if (folder.entries.length === 0) return <Description>This folder is empty.</Description>;
  if (visibleEntries(folder.entries, showHidden).length > 0) return null;
  return <Description>This folder has only hidden files.</Description>;
}
