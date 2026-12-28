import { useEffect, useLayoutEffect, useRef } from "react";
import { onPanel, panelNow, putBack, type LeftPanel } from "./panelTrail";

const shownPanel = () => document.querySelector<HTMLElement>(".sidepanel aside");

/**
 * Keyboard focus follows the side panel: to its title when one opens or another takes its place,
 * and back to what had it (a tile, Find, a button) when the panel closes. `key` names the panel
 * shown, null with none; what had it can be drawn anew by then (the notice over the diagram), and is found by its words.
 * Going back to a panel (`wentBack`) puts it as it was left, on the control used there.
 */
export function usePanelFocus(key: string | null, wentBack: boolean) {
  const was = useRef<string | null>(null);
  const before = useRef<HTMLElement | null>(null);
  // Kept as it happens: a control that goes when its panel opens has lost the focus by the time this hears of it.
  const outside = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && !e.target.closest(".sidepanel")) outside.current = e.target;
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);
  // A panel is left by a click or a key: how it is just before is how it was left.
  const trail = useRef<LeftPanel[]>([]);
  const last = useRef<LeftPanel | null>(null);
  useEffect(() => {
    const keep = (e: Event) => {
      const panel = shownPanel();
      last.current = panel && was.current ? panelNow(was.current, panel, e.target) : null;
    };
    document.addEventListener("click", keep, true);
    document.addEventListener("keydown", keep, true);
    return () => {
      document.removeEventListener("click", keep, true);
      document.removeEventListener("keydown", keep, true);
    };
  }, []);
  // Before it is painted, so a panel come back to is never seen at its top first.
  useLayoutEffect(() => {
    const prev = was.current;
    was.current = key;
    if (key === prev) return;
    const { trail: now, back: left } = onPanel(trail.current, last.current?.key === prev ? last.current : null, key, wentBack);
    trail.current = now;
    if (key === null) {
      const back = before.current;
      before.current = null;
      const same = back?.isConnected ? back : [...document.querySelectorAll<HTMLElement>("main button")].find((b) => !!back?.textContent && b.textContent === back.textContent);
      same?.focus({ preventScroll: true });
      return;
    }
    if (prev === null) {
      const now = document.activeElement;
      const gone = outside.current?.isConnected ? null : outside.current;
      before.current = now instanceof HTMLElement && now !== document.body ? now : gone;
    }
    const panel = shownPanel();
    if (panel && left && putBack(panel, left)) return;
    const title = document.querySelector<HTMLElement>(".sidepanel aside h2");
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the panel changes
  }, [key]);
}
