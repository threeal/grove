import styles from "./EntryIcon.module.css";

/** The shape of each icon, drawn with lines in a 24 by 24 box. */
const SHAPES = {
  folder:
    "M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2.5h9A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z",
  image:
    "M4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11A1.5 1.5 0 0 1 4.5 5zM3.5 17l5-5 4 4 3-3 5 4.5M14.5 9.5h.01",
  file: "M6 4.5A1.5 1.5 0 0 1 7.5 3H14l4 4v12.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19.5zM14 3v4h4",
  other: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM6.5 6.5l11 11",
};

/**
 * Renders a decorative icon for an entry, hidden from screen readers.
 *
 * @param props - The component props.
 * @param props.shape - What the icon shows.
 * @returns The icon.
 */
export default function EntryIcon({ shape }: { shape: keyof typeof SHAPES }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={shape === "folder" ? `${styles.icon} ${styles.folder}` : styles.icon}
    >
      <path d={SHAPES[shape]} />
    </svg>
  );
}
