import { useEffect, useEffectEvent, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import * as v from "valibot";

import { type Entry, fileUrl, folderPageUrl, joinPath, viewPageUrl } from "../files/folder.ts";
import { isImage } from "../files/image.ts";
import Button from "./Button.tsx";
import Description from "./Description.tsx";

import styles from "./ImageView.module.css";

/** The schema of the location state of a view that was opened from its folder's page. */
const OpenedStateSchema = v.object({ openedFromFolder: v.literal(true) });

/** The location state for links that open a view from its folder's page. */
export const OPENED_STATE: v.InferOutput<typeof OpenedStateSchema> = { openedFromFolder: true };

/**
 * Renders an image in full over its folder's page, with ways to move to the images next to it.
 *
 * @param props - The component props.
 * @param props.folder - The folder's path.
 * @param props.entries - The folder's entries, in the order to move through them.
 * @param props.name - The image's file name.
 * @returns A modal dialog element.
 */
export default function ImageView({
  folder,
  entries,
  name,
}: {
  folder: string;
  entries: Entry[];
  name: string;
}) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const dialog = useRef<HTMLDialogElement>(null);

  const images = entries.filter((entry) => entry.kind === "file" && isImage(entry.name));
  const index = images.findIndex((entry) => entry.name === name);
  const image = images[index];
  const previous = images[index - 1];
  const next = index === -1 ? undefined : images[index + 1];

  const close = () => {
    // Going back keeps the history free of views that were already closed.
    if (v.is(OpenedStateSchema, state)) void navigate(-1);
    else void navigate(folderPageUrl(folder), { replace: true });
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const target = { ArrowLeft: previous, ArrowRight: next }[event.key];
    if (target === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    void navigate(viewPageUrl(joinPath(folder, target.name)), { replace: true, state });
  });

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      element?.close();
    };
  }, []);

  const path = joinPath(folder, name);
  return (
    <dialog
      ref={dialog}
      aria-label={name}
      className={styles.view}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className={styles.header}>
        <span className={styles.name}>{name}</span>
        {image && (
          <a href={fileUrl(path)} target="_blank" rel="noreferrer">
            Open original
          </a>
        )}
        <Button onClick={close}>Close</Button>
      </header>
      <div className={styles.content}>
        {image ? (
          // The modification time makes the browser load the image again once it's overwritten.
          <img
            key={name}
            src={`${fileUrl(path)}?modified=${image.modified}`}
            alt={name}
            className={styles.image}
          />
        ) : (
          <Description>There&apos;s no such image in this folder.</Description>
        )}
      </div>
      <nav aria-label="Images" className={styles.navigation}>
        <ImageLink folder={folder} image={previous} state={state}>
          ← Previous
        </ImageLink>
        {image && (
          <span>
            {index + 1} of {images.length}
          </span>
        )}
        <ImageLink folder={folder} image={next} state={state}>
          Next →
        </ImageLink>
      </nav>
    </dialog>
  );
}

/**
 * Renders a link that replaces the view with another image's, or an empty space if there's none.
 *
 * @param props - The component props.
 * @param props.folder - The folder's path.
 * @param props.image - The image to move to, if any.
 * @param props.state - The location state to keep.
 * @param props.children - The link's label.
 * @returns A link, or an empty element.
 */
function ImageLink({
  folder,
  image,
  state,
  children,
}: {
  folder: string;
  image: Entry | undefined;
  state: unknown;
  children: string;
}) {
  if (image === undefined) return <span />;
  return (
    <Link to={viewPageUrl(joinPath(folder, image.name))} replace state={state} title={image.name}>
      {children}
    </Link>
  );
}
