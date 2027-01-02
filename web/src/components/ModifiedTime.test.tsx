import { afterEach, describe, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";

import ModifiedTime from "./ModifiedTime.tsx";

afterEach(() => {
  vi.useRealTimers();
});

describe("ModifiedTime", () => {
  test("keeps up with the time", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const screen = await render(<ModifiedTime millis={Date.now()} />);
    await expect.element(screen.getByText("just now")).toBeVisible();
    vi.advanceTimersByTime(60_000);
    await expect.element(screen.getByText("1 minute ago")).toBeVisible();
  });
});
