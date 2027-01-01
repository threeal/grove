import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";

import EntryTable from "./EntryTable.tsx";

/**
 * Renders a table with two images and a file that isn't one.
 *
 * @returns The rendered screen.
 */
function renderTable() {
  const entries = ["1.png", "2.png", "notes.md"].map(
    (name) => ({ name, kind: "file", size: 1, modified: null }) as const,
  );
  return render(
    <MemoryRouter>
      <EntryTable folder="a" entries={entries} />
    </MemoryRouter>,
  );
}

/**
 * Makes loading any URL return a PNG image.
 *
 * @returns The spy on loading URLs.
 */
function serveImages() {
  return vi
    .spyOn(window, "fetch")
    .mockImplementation(async () => new Response("", { headers: { "Content-Type": "image/png" } }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("EntryTable", () => {
  test("copies an image and shows that it worked", async () => {
    const write = vi.spyOn(navigator.clipboard, "write").mockResolvedValue();
    const fetch = serveImages();
    const screen = await renderTable();
    await expect.poll(() => screen.getByRole("button", { name: "Copy" }).length).toBe(2);
    await screen.getByRole("button", { name: "Copy" }).first().click();
    await expect.element(screen.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(write).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith("/api/files/a/1.png");
  });

  test("shows only how copying the last image went", async () => {
    serveImages();
    const finishes: (() => void)[] = [];
    vi.spyOn(navigator.clipboard, "write").mockImplementation(
      () =>
        new Promise((resolve) => {
          finishes.push(resolve);
        }),
    );
    const screen = await renderTable();
    const row = (name: string) => screen.getByRole("row", { name: new RegExp(name) });
    await row("1.png").getByRole("button").click();
    await expect.element(row("1.png").getByRole("button")).toHaveTextContent("Copying…");
    await row("2.png").getByRole("button").click();
    await expect.element(row("2.png").getByRole("button")).toHaveTextContent("Copying…");
    for (const finish of finishes) finish();
    await expect.element(row("2.png").getByRole("button")).toHaveTextContent("Copied");
    await expect.element(row("1.png").getByRole("button", { name: "Copy" })).toBeVisible();
  });

  test("tells that copying failed until dismissed", async () => {
    serveImages();
    vi.spyOn(navigator.clipboard, "write").mockRejectedValue(new Error("refused"));
    const screen = await renderTable();
    await screen.getByRole("button", { name: "Copy" }).first().click();
    await expect.element(screen.getByText("1.png can't be copied.")).toBeVisible();
    await screen.getByRole("button", { name: "Dismiss" }).click();
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  });

  test("explains why copying isn't available", async () => {
    vi.spyOn(window, "isSecureContext", "get").mockReturnValue(false);
    const screen = await renderTable();
    await screen.getByRole("button", { name: "Copy" }).first().click();
    await expect.element(screen.getByText(/over HTTPS/)).toBeVisible();
    await screen.getByRole("button", { name: "Dismiss" }).click();
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  });
});
