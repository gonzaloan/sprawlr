import { useSyncExternalStore } from "react";

/** From here on a drawing's panel is wide; in a smaller window the drawing needs that room more. */
const WIDE = "(min-width: 1280px)";
/** Below this the panel is a sheet over the bottom of the screen (`.sidepanel` in styles.css), and covers nothing on the right. */
const NARROW = "(max-width: 900px)";
/** How much of the screen the sheet takes. */
const SHEET = 0.5;

const matches = (query: string) => window.matchMedia(query).matches;
const subscribe = (changed: () => void) => {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
};

/** What of the diagram a panel covers in this window, kept up with its size. */
export function useWindowShape() {
  const wide = useSyncExternalStore(subscribe, () => matches(WIDE));
  /** The sheet's height, in a window narrow enough for the panel to be one; 0 in a wider one. */
  const sheet = useSyncExternalStore(subscribe, () => (matches(NARROW) ? Math.round(window.innerHeight * SHEET) : 0));
  return { wide, sheet };
}
