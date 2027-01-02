import { useEffect, useEffectEvent, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import * as v from "valibot";

import { type Entry, fileUrl, folderPageUrl, joinPath } from "../files/folder.ts";
import { isImage } from "../files/image.ts";
import Button from "./Button.tsx";
import Description from "./Description.tsx";

import styles from "./ImageView.module.css";

/** The schema of the location state of a view that was opened from a folder's page. */
export const OpenedStateSchema = v.object({
  /** The path of the folder on that page, which may be above the image's own folder. */
  openedFrom: v.string(),
});

/** The location state of a view that was opened from a folder's page. */
export type OpenedState = v.InferOutput<typeof OpenedStateSchema>;

/**
 * Renders an image in a popup over its folder's page.
 *
 * @param props - The component props.
 * @param props.folder - The folder's path.
 * @param props.entries - The folder's entries.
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
  const pressedOutside = useRef(false);

  const image = entries.find(
    (entry) => entry.name === name && entry.kind === "file" && isImage(name),
  );

  const close = () => {
    // Going back keeps the history free of views that were already closed.
    if (v.is(OpenedStateSchema, state)) void navigate(-1);
    else void navigate(folderPageUrl(folder), { replace: true });
  };

  // Only the area around the popup belongs to the dialog itself. A press has to start there too, so
  // that dragging out of the popup doesn't close it.
  const onPointerDown = useEffectEvent((event: PointerEvent) => {
    pressedOutside.current = event.target === dialog.current;
  });
  const onClick = useEffectEvent((event: MouseEvent) => {
    if (pressedOutside.current && event.target === dialog.current) close();
  });

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Otherwise, the first link is focused, as if it were selected.
    element?.focus();
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("click", onClick);
      element?.close();
    };
  }, []);

  const path = joinPath(folder, name);
  // The modification time makes the browser load the image again once it's overwritten.
  const src = image && `${fileUrl(path)}?modified=${image.modified}`;
  return (
    <dialog
      ref={dialog}
      aria-label={name}
      tabIndex={-1}
      className={styles.view}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className={styles.popup}>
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
          {src !== undefined ? (
            <img src={src} alt={name} className={styles.image} />
          ) : (
            <Description>There&apos;s no such image in this folder.</Description>
          )}
        </div>
      </div>
    </dialog>
  );
}
