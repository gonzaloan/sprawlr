import { useEffect } from "react";
import { useStore } from "@xyflow/react";

/** Signals on the diagram keep a readable size on screen however far it is zoomed out (the same rule as step badges). */
export const readable = (zoom: number) => Math.min(2.6, Math.max(1, 0.85 / zoom));

/** Sets `--readable` on the diagram, for the chips and dots on its tiles. */
export function Readable() {
  const zoom = useStore((s) => s.transform[2]);
  const node = useStore((s) => s.domNode);
  useEffect(() => {
    node?.style.setProperty("--readable", String(readable(zoom)));
  }, [node, zoom]);
  return null;
}
