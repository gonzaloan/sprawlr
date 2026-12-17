import { useEffect, useRef } from "react";

/**
 * Keyboard focus follows the side panel: to its title when one opens or another takes its place,
 * and back to what had it (a tile, Find, a button) when the panel closes. `key` names the panel
 * shown, null with none. What needs attention keeps its own when it comes back to the item left.
 */
export function usePanelFocus(key: string | null, ownFocus: boolean) {
  const was = useRef<string | null>(null);
  const before = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const prev = was.current;
    was.current = key;
    if (key === prev) return;
    if (key === null) {
      const back = before.current;
      before.current = null;
      if (back?.isConnected) back.focus({ preventScroll: true });
      return;
    }
    if (prev === null) before.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    if (ownFocus && document.querySelector(".sidepanel aside")?.contains(document.activeElement)) return;
    const title = document.querySelector<HTMLElement>(".sidepanel aside h2");
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }, [key, ownFocus]);
}
