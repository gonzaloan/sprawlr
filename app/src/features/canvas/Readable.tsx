import { useEffect } from "react";
import { useStore } from "@xyflow/react";

/** Signals on the diagram keep a readable size on screen however far it is zoomed out (the same rule as step badges). */
export const readable = (zoom: number) => Math.min(2.6, Math.max(1, 0.85 / zoom));

/** Below this zoom a tile's name needs more of the tile to be read. */
const FAR = 0.8;

/** Sets `--readable` on the diagram, for the chips, dots and names on its tiles. */
export function Readable() {
  const zoom = useStore((s) => s.transform[2]);
  const node = useStore((s) => s.domNode);
  useEffect(() => {
    node?.style.setProperty("--readable", String(readable(zoom)));
    // Far out, tiles make room for their names (styles.css).
    node?.toggleAttribute("data-far", zoom < FAR);
  }, [node, zoom]);
  return null;
}
