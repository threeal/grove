import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import type { Folder } from "../files/folder.ts";
import { Client, ClientContext } from "../live/index.ts";
import { FakeConnection } from "../live/testing.ts";
import FolderPage from "./FolderPage.tsx";

/**
 * Renders the page at `url`, connected to a fake server.
 *
 * @param url - The page's URL.
 * @returns The rendered screen, the connection, and a function that syncs the folder at a path.
 */
async function renderPage(url: string) {
  const connection = new FakeConnection();
  const client = new Client(connection.connect);
  connection.open();
  const routes = ["/", "/browse/*"].map((path) => ({ path, Component: FolderPage }));
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const screen = await render(
    <ClientContext value={client}>
      <RouterProvider router={router} />
    </ClientContext>,
  );
  const sync = async (path: string, folder: Folder) => {
    const key = `folder:${path}`;
    await expect.poll(() => connection.sent).toContainEqual({ type: "subscribe", key });
    connection.receive({ type: "sync", key, value: folder });
  };
  return { screen, connection, sync };
}

test("folders open and lead back up", async () => {
  const entry = { kind: "folder", size: null, modified: null } as const;
  const { screen, sync } = await renderPage("/");
  await expect.element(screen.getByText("Loading…")).toBeVisible();
  await sync("", { entries: [{ ...entry, name: "my files" }] });
  await screen.getByRole("link", { name: "my files" }).click();
  await sync("my files", { entries: [{ ...entry, name: "v1.2" }] });
  await screen.getByRole("link", { name: "v1.2" }).click();
  await sync("my files/v1.2", { entries: [] });
  await expect.element(screen.getByText("This folder is empty.")).toBeVisible();
  await expect.element(screen.getByText("v1.2")).toHaveAttribute("aria-current", "page");

  await screen.getByRole("link", { name: "my files" }).click();
  await expect.element(screen.getByText("my files")).toHaveAttribute("aria-current", "page");
  await screen.getByRole("link", { name: "Home" }).click();
  await expect.element(screen.getByText("Home")).toHaveAttribute("aria-current", "page");
});

test("files link to their contents and show their details", async () => {
  // Wide enough to show every column.
  await page.viewport(1024, 768);
  const modified = new Date(2027, 0, 2).getTime();
  const { screen, sync } = await renderPage("/browse/a/");
  await sync("a", {
    entries: [
      { name: "shot 1.png", kind: "file", size: 1500, modified },
      { name: "socket", kind: "other", size: null, modified: null },
    ],
  });
  const link = screen.getByRole("link", { name: "shot 1.png" });
  await expect.element(link).toHaveAttribute("href", "/api/files/a/shot%201.png");
  await expect.element(link).toHaveAttribute("target", "_blank");
  await expect.element(screen.getByText("1.5 kB")).toBeVisible();
  await expect.element(screen.getByText(/2027/)).toBeVisible();
  await expect.element(screen.getByText(/socket/)).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "socket" })).not.toBeInTheDocument();
});

test("the listing follows the folder's changes", async () => {
  const entry = { kind: "file", size: 1, modified: null } as const;
  const { screen, connection, sync } = await renderPage("/browse/a");
  await sync("a", { entries: [{ ...entry, name: "old.png" }] });
  await expect.element(screen.getByRole("link", { name: "old.png" })).toBeVisible();
  await sync("a", { entries: [{ ...entry, name: "new.png" }] });
  await expect.element(screen.getByRole("link", { name: "new.png" })).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "old.png" })).not.toBeInTheDocument();

  connection.close();
  await expect.element(screen.getByText(/can't be reached/)).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "new.png" })).toBeVisible();
  connection.open();
  await expect.element(screen.getByText(/can't be reached/)).not.toBeInTheDocument();

  await sync("a", { error: "missing" });
  await expect.element(screen.getByText("This folder doesn't exist.")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "Home" })).toBeVisible();
});
