import styles from "./Switch.module.css";

/**
 * Renders a switch that turns something on or off.
 *
 * @param props - The component props.
 * @param props.label - What the switch turns on.
 * @param props.checked - Whether it's on.
 * @param props.onChange - Called with whether it should be on.
 * @returns A labeled switch.
 */
export default function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={styles.label}>
      <input
        type="checkbox"
        role="switch"
        className={styles.switch}
        aria-checked={checked}
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      {label}
    </label>
  );
}
