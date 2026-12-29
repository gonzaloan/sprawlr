import type { Point } from "./layout";

/** Where the camera is: the diagram's offset on screen, and its scale. */
export type View = { x: number; y: number; zoom: number };

/** The view `by` times closer, with the point of the diagram under `at` staying there. */
export function zoomAbout(now: View, by: number, at: Point, furthest: number, closest: number): View {
  const zoom = Math.min(closest, Math.max(furthest, now.zoom * by));
  const k = zoom / now.zoom;
  return { x: at.x - (at.x - now.x) * k, y: at.y - (at.y - now.y) * k, zoom };
}
