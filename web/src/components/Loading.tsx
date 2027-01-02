import Description from "./Description.tsx";

import styles from "./Loading.module.css";

/**
 * Renders a message to show while something loads, which stays hidden and takes no space at first
 * so that it doesn't flash when loading is quick.
 *
 * @param props - The component props.
 * @param props.children - The message.
 * @returns The message.
 */
export default function Loading({ children }: { children: string }) {
  return (
    <div className={styles.loading}>
      <Description>{children}</Description>
    </div>
  );
}
