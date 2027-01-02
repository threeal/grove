import { useEffect, useLayoutEffect, useRef } from "react";
import { NavigationType, useNavigationType } from "react-router";

/**
 * Scrolls the page to the top when it shows another folder, or to where the folder was last
 * scrolled to when going back or forward to it.
 *
 * The browser can't do this by itself, since it scrolls before the folder is shown.
 *
 * @param path - The path of the shown folder, or `undefined` if none is shown yet.
 */
export function useFolderScroll(path: string | undefined): void {
  const navigationType = useNavigationType();
  const shownPath = useRef(path);
  const positions = useRef(new Map<string | undefined, number>());

  useEffect(() => {
    const savePosition = () => {
      positions.current.set(shownPath.current, window.scrollY);
    };
    const { scrollRestoration } = window.history;
    window.history.scrollRestoration = "manual";
    window.addEventListener("scroll", savePosition);
    return () => {
      window.history.scrollRestoration = scrollRestoration;
      window.removeEventListener("scroll", savePosition);
    };
  }, []);

  useLayoutEffect(() => {
    if (shownPath.current === path) return;
    shownPath.current = path;
    const position =
      navigationType === NavigationType.Pop ? positions.current.get(path) : undefined;
    window.scrollTo(0, position ?? 0);
  }, [path, navigationType]);
}
