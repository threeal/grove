import { createBrowserRouter } from "react-router";

import FolderPage from "./pages/FolderPage.tsx";
import NotFoundPage from "./pages/NotFoundPage.tsx";

export const router = createBrowserRouter([
  { path: "/", Component: FolderPage },
  { path: "/browse/*", Component: FolderPage },
  { path: "/view/*", Component: FolderPage },
  { path: "*", Component: NotFoundPage },
]);
