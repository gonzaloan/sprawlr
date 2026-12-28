import { useEffect } from "react";
import { useStore } from "@xyflow/react";

/** Signals on the diagram keep a readable size on screen however far it is zoomed out (the same rule as step badges). */
export const readable = (zoom: number) => Math.min(2.6, Math.max(1, 0.85 / zoom));

/** What keeps its size on screen all the way out: the apps' names, by which a big account is read as a map. */
const sameSize = (zoom: number) => Math.min(5, Math.max(1, 1 / zoom));

/** Below this zoom a tile's name needs more of the tile to be read. */
const FAR = 0.8;
/** Below this one only the apps' names read. */
const MAP = 0.4;

/** Sets `--readable` on the diagram, for the chips, dots and names on its tiles, and `--same-size` for its apps' names. */
export function Readable() {
  const zoom = useStore((s) => s.transform[2]);
  const node = useStore((s) => s.domNode);
  useEffect(() => {
    node?.style.setProperty("--readable", String(readable(zoom)));
    node?.style.setProperty("--same-size", String(sameSize(zoom)));
    // Far out, tiles make room for their names (styles.css).
    node?.toggleAttribute("data-far", zoom < FAR);
    node?.toggleAttribute("data-map", zoom < MAP);
  }, [node, zoom]);
  return null;
}
