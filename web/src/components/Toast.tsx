import Button from "./Button.tsx";

import styles from "./Toast.module.css";

/**
 * Renders a message at the bottom of the window, announced by screen readers, until it's dismissed.
 *
 * @param props - The component props.
 * @param props.children - The message.
 * @param props.onDismiss - Called when the user dismisses the message.
 * @returns The message with a button to dismiss it.
 */
export default function Toast({
  children,
  onDismiss,
}: {
  children: string;
  onDismiss: () => void;
}) {
  return (
    <div role="alert" className={styles.toast}>
      <span>{children}</span>
      <Button onClick={onDismiss}>Dismiss</Button>
    </div>
  );
}
