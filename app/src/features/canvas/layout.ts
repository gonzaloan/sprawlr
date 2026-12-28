// Where everything goes on the diagram: an account drawn by its apps in rows of them (arrange.ts),
// anything else as ELK layers it (elk.ts).
import type { CanvasModel } from "../../domain";
import { arrange, cloudOfApps } from "./arrange";
import { elkLayout, type Layout, type LayoutOptions } from "./elk";

export { TILE, type Layout, type LayoutOptions, type Placed, type Point } from "./elk";

/** The layout of each diagram still in use, so coming back to one (from a drawing) draws it at once. */
const done = new WeakMap<CanvasModel, { layout: Layout; way: string }>();
const wayOf = (opts: LayoutOptions) => JSON.stringify(opts);

/** A diagram's layout, when it was already worked out this way. */
export function laidOut(m: CanvasModel, opts: LayoutOptions = {}): Layout | null {
  const kept = done.get(m);
  return kept?.way === wayOf(opts) ? kept.layout : null;
}

export async function layout(m: CanvasModel, opts: LayoutOptions = {}): Promise<Layout> {
  const kept = laidOut(m, opts);
  if (kept) return kept;
  const l = await (cloudOfApps(m) ? arrange(m, opts) : elkLayout(m, opts));
  done.set(m, { layout: l, way: wayOf(opts) });
  return l;
}
