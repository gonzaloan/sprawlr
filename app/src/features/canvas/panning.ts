import type { Layout } from "./elk";

/** How much of the diagram stays in sight, however far it is moved: a component's worth. */
const KEEPS = 180;

export interface Seen {
  /** The canvas, on screen. */
  width: number;
  height: number;
  /** What the side panel, or the sheet it becomes, covers of it. */
  coveredRight: number;
  coveredBottom: number;
  zoom: number;
}

type Extent = [[number, number], [number, number]];

/** What the diagram spans, in its own coordinates. */
export function spanOf({ placed }: Layout): Extent {
  const top = placed.filter((p) => !p.parent);
  return [
    [Math.min(...top.map((p) => p.x)), Math.min(...top.map((p) => p.y))],
    [Math.max(...top.map((p) => p.x + p.w)), Math.max(...top.map((p) => p.y + p.h))],
  ];
}

/** How far the view may be moved so some of the diagram is always in sight, beside the panel. */
export function panLimits([[left, top], [right, bottom]]: Extent, seen: Seen): Extent {
  const free = { x: seen.width - seen.coveredRight, y: seen.height - seen.coveredBottom };
  const keeps = { x: Math.min(KEEPS, free.x / 2), y: Math.min(KEEPS, free.y / 2) };
  return [
    [left - (free.x - keeps.x) / seen.zoom, top - (free.y - keeps.y) / seen.zoom],
    [right + (seen.width - keeps.x) / seen.zoom, bottom + (seen.height - keeps.y) / seen.zoom],
  ];
}
