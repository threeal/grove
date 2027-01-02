import Description from "./Description.tsx";

import styles from "./Loading.module.css";

/**
 * Renders a loading message, which stays hidden and takes no space at first so that it doesn't
 * flash when loading is quick.
 *
 * @returns The loading message.
 */
export default function Loading() {
  return (
    <div className={styles.loading}>
      <Description>Loading…</Description>
    </div>
  );
}
