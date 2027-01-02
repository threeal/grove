import { useEffect, useState } from "react";

import { formatRelativeTime, formatTime } from "../files/format.ts";

/** How often the shown time is updated. */
const UPDATE_INTERVAL = 30_000;

/**
 * Renders when something was last modified, by how long ago that was, with the exact time shown
 * when hovering over it.
 *
 * @param props - The component props.
 * @param props.millis - The time in milliseconds since the Unix epoch.
 * @returns A time element.
 */
export default function ModifiedTime({ millis }: { millis: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, UPDATE_INTERVAL);
    return () => {
      clearInterval(interval);
    };
  }, []);
  return (
    <time dateTime={new Date(millis).toISOString()} title={formatTime(millis)}>
      {formatRelativeTime(millis, now)}
    </time>
  );
}
