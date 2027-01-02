import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import type { Folder } from "../files/folder.ts";
import { Client, ClientContext } from "../live/index.ts";
import { FakeConnection } from "../live/testing.ts";
import FolderPage from "./FolderPage.tsx";

/**
 * Renders the page at `url`, connected to a fake server.
 *
 * @param url - The page's URL.
 * @returns The rendered screen, the router, the connection, and a function that syncs the folder at
 *   a path.
 */
async function renderPage(url: string) {
  const connection = new FakeConnection();
  const client = new Client(connection.connect);
  connection.open();
  const routes = ["/", "/browse/*", "/view/*"].map((path) => ({ path, Component: FolderPage }));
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
  return { screen, router, connection, sync };
}

beforeEach(() => {
  localStorage.clear();
});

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

test("a folder stays until the next one is loaded", async () => {
  const { screen, router, sync } = await renderPage("/");
  const entries = Array.from({ length: 100 }, (_, index) => `${index}`).map(
    (name) => ({ name, kind: "folder", size: null, modified: null }) as const,
  );
  await sync("", { entries });
  await expect.element(screen.getByRole("link", { name: "99" })).toBeVisible();
  window.scrollTo(0, 500);
  await expect.poll(() => window.scrollY).toBe(500);

  await screen.getByRole("link", { name: "20" }).click();
  await expect.element(screen.getByText("Loading…")).toBeInTheDocument();
  await expect.element(screen.getByRole("link", { name: "99" })).toBeInTheDocument();
  await expect.element(screen.getByText("Home")).toHaveAttribute("aria-current", "page");
  const scrolled = window.scrollY;
  await sync("20", { entries });
  await expect.element(screen.getByText("20").first()).toHaveAttribute("aria-current", "page");
  await expect.poll(() => window.scrollY).toBe(0);

  // The folder shown before is there right away, without waiting for it to sync.
  await router.navigate(-1);
  await expect.element(screen.getByText("Home")).toHaveAttribute("aria-current", "page");
  await expect.element(screen.getByText("Loading…")).not.toBeInTheDocument();
  await expect.poll(() => window.scrollY).toBe(scrolled);
});

test("a folder opened while disconnected shows once the server is back", async () => {
  const entry = { kind: "folder", size: null, modified: null } as const;
  const { screen, connection, sync } = await renderPage("/");
  await sync("", { entries: [{ ...entry, name: "a" }] });
  await expect.element(screen.getByRole("link", { name: "a" })).toBeVisible();
  connection.close();
  await screen.getByRole("link", { name: "a" }).click();
  await expect.element(screen.getByText("a", { exact: true })).toHaveAttribute("aria-current");
  await expect.element(screen.getByText(/will open once it's back/)).toBeVisible();
  await expect.element(screen.getByRole("table")).not.toBeInTheDocument();

  // The folder shown before doesn't come back while the new one loads.
  connection.open();
  await expect.element(screen.getByText("Loading…")).toBeInTheDocument();
  await expect.element(screen.getByRole("table")).not.toBeInTheDocument();
  await sync("a", { entries: [{ ...entry, name: "b" }] });
  await expect.element(screen.getByRole("link", { name: "b" })).toBeVisible();
});

test("files link to their contents and show their details", async () => {
  // Wide enough to show every column.
  await page.viewport(1024, 768);
  const modified = new Date(2020, 0, 2).getTime();
  const { screen, sync } = await renderPage("/browse/a/");
  await sync("a", {
    entries: [
      { name: "notes 1.md", kind: "file", size: 1500, modified },
      { name: "socket", kind: "other", size: null, modified: null },
    ],
  });
  const link = screen.getByRole("link", { name: "notes 1.md" });
  await expect.element(link).toHaveAttribute("href", "/api/files/a/notes%201.md");
  await expect.element(link).toHaveAttribute("target", "_blank");
  await expect.element(screen.getByText("1.5 kB")).toBeVisible();
  await expect.element(screen.getByText(/2020/)).toBeVisible();
  await expect.element(screen.getByText(/socket/)).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "socket" })).not.toBeInTheDocument();
});

test("an added entry disappears once it's removed", async () => {
  const entry = { kind: "file", size: 1, modified: null } as const;
  const { screen, sync } = await renderPage("/");
  await sync("", { entries: [{ ...entry, name: "a" }] });
  await expect.element(screen.getByRole("link", { name: "a" })).toBeVisible();
  await sync("", {
    entries: [
      { ...entry, name: "a" },
      { ...entry, name: "b" },
    ],
  });
  const added = screen.getByRole("link", { name: "b" });
  await expect.element(added).toBeVisible();
  const row = added.element().closest("tr");
  // Its animation for being added has to be over, including the event that tells so.
  await Promise.all(row?.getAnimations().map((animation) => animation.finished) ?? []);
  await new Promise((resolve) => {
    setTimeout(resolve, 50);
  });
  await sync("", { entries: [{ ...entry, name: "a" }] });
  await expect.poll(() => row?.isConnected).toBe(false);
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

/**
 * Creates an image file's entry.
 *
 * @param name - The file's name.
 * @param modified - When it was last modified.
 * @returns The entry.
 */
function imageEntry(name: string, modified = 1) {
  return { name, kind: "file", size: 1, modified } as const;
}

test("images open over the listing and close back to it", async () => {
  const { screen, router, sync } = await renderPage("/browse/a");
  await sync("a", {
    entries: [imageEntry("1.png"), imageEntry("2.txt"), imageEntry("3.png")],
  });
  await screen.getByRole("link", { name: "1.png" }).click();
  expect(router.state.location.pathname).toBe("/view/a/1.png");
  const image = screen.getByRole("img");
  await expect.element(image).toHaveAttribute("src", "/api/files/a/1.png?modified=1");
  await screen.getByRole("button", { name: "Close" }).click();
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/browse/a");
  expect(router.state.historyAction).toBe("POP");
});

test("an image closes when clicking around it, but not on it", async () => {
  const { screen, sync } = await renderPage("/view/a/1.png");
  await sync("a", { entries: [imageEntry("1.png")] });
  const dialog = screen.getByRole("dialog");
  await screen.getByText("1.png", { exact: true }).last().click();
  await expect.element(dialog).toBeVisible();
  await userEvent.click(document.body, { position: { x: 2, y: 2 }, force: true });
  await expect.element(dialog).not.toBeInTheDocument();
});

test("an image opened by its link closes to its folder", async () => {
  const { screen, router, sync } = await renderPage("/view/a/1.png");
  await sync("a", { entries: [imageEntry("1.png")] });
  await expect.element(screen.getByRole("dialog", { name: "1.png" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/browse/a");
});

test("an open image follows its file's changes", async () => {
  const { screen, sync } = await renderPage("/view/1.png");
  await sync("", { entries: [imageEntry("1.png"), imageEntry("2.png")] });
  const image = screen.getByRole("img");
  await expect.element(image).toHaveAttribute("src", "/api/files/1.png?modified=1");
  await sync("", { entries: [imageEntry("1.png", 2), imageEntry("2.png")] });
  await expect.element(image).toHaveAttribute("src", "/api/files/1.png?modified=2");
  await sync("", { entries: [imageEntry("2.png")] });
  await expect.element(screen.getByText("There's no such image in this folder.")).toBeVisible();
});

/**
 * Creates a folder's entry.
 *
 * @param name - The folder's name.
 * @returns The entry.
 */
function folderEntry(name: string) {
  return { name, kind: "folder", size: null, modified: null } as const;
}

test("folders expand in place and follow their changes", async () => {
  const { screen, connection, sync } = await renderPage("/");
  await sync("", { entries: [folderEntry("a"), imageEntry("z.png")] });
  const toggle = screen.getByRole("button", { name: "Contents of a" });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await sync("a", { entries: [folderEntry("b")] });
  await screen.getByRole("button", { name: "Contents of b" }).click();
  await sync("a/b", { entries: [] });
  await expect.element(screen.getByText("This folder is empty.")).toBeVisible();
  await sync("a/b", { entries: [imageEntry("1.png")] });
  await expect.element(screen.getByRole("link", { name: "1.png" })).toBeVisible();
  await sync("a/b", { error: "forbidden" });
  await expect.element(screen.getByText(/isn't allowed/)).toBeVisible();

  await toggle.click();
  await expect.element(screen.getByText(/isn't allowed/)).not.toBeInTheDocument();
  expect(connection.sent).toContainEqual({ type: "unsubscribe", key: "folder:a/b" });
});

test("expanded folders stay as they were after opening an image or a folder", async () => {
  const { screen, router, sync } = await renderPage("/");
  await sync("", { entries: [folderEntry("a"), folderEntry("c")] });
  await screen.getByRole("button", { name: "Contents of a" }).click();
  await sync("a", { entries: [imageEntry("1.png")] });
  await screen.getByRole("link", { name: "1.png" }).click();
  await expect.element(screen.getByRole("dialog", { name: "1.png" })).toBeVisible();
  expect(router.state.location.pathname).toBe("/view/a/1.png");
  await expect.element(screen.getByText("Home")).toHaveAttribute("aria-current", "page");
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/");
  await expect.element(screen.getByRole("link", { name: "1.png" })).toBeVisible();

  await screen.getByRole("link", { name: "c" }).click();
  await sync("c", { entries: [] });
  await expect.element(screen.getByText("This folder is empty.")).toBeVisible();
  await router.navigate(-1);
  await expect.element(screen.getByRole("link", { name: "1.png" })).toBeVisible();
});

test("hidden files show only when switched on, which is remembered", async () => {
  const { screen, sync } = await renderPage("/");
  await sync("", { entries: [folderEntry("a"), folderEntry(".git"), imageEntry("1.png")] });
  await expect.element(screen.getByRole("link", { name: "1.png" })).toBeVisible();
  await expect.element(screen.getByRole("link", { name: ".git" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Contents of a" }).click();
  await sync("a", { entries: [imageEntry(".2.png")] });
  await expect.element(screen.getByText("This folder has only hidden files.")).toBeVisible();

  const toggle = screen.getByRole("switch", { name: "Show hidden files" });
  await toggle.click();
  await expect.element(screen.getByRole("link", { name: ".git" })).toBeVisible();
  await expect.element(screen.getByRole("link", { name: ".2.png" })).toBeVisible();
  await screen.unmount();

  const again = await renderPage("/");
  await again.sync("", { entries: [folderEntry(".git")] });
  await expect.element(again.screen.getByRole("link", { name: ".git" })).toBeVisible();
  await again.screen.getByRole("switch", { name: "Show hidden files" }).click();
  await expect.element(again.screen.getByText("This folder has only hidden files.")).toBeVisible();
  await expect.element(again.screen.getByRole("link", { name: ".git" })).not.toBeInTheDocument();
});

test("a hidden image opens by its link", async () => {
  const { screen, sync } = await renderPage("/view/.a/.1.png");
  await sync(".a", { entries: [imageEntry(".1.png")] });
  await expect.element(screen.getByRole("dialog", { name: ".1.png" })).toBeVisible();
});
