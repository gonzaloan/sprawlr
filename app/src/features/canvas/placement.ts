// Where things sit on the laid-out diagram besides its routes: a tile's chips, its dot, a box's name,
// and the step numbers and labels that keep off them. Pure geometry on the layout, at the scale shown.
import type { TileSignal } from "../../domain";
import type { Layout, Point } from "./layout";
import { placeMarks, type Mark, type Rect } from "./route";

/** Where a chip hangs: over the top edge or under the bottom one, so far in from the left or the right side. */
export type ChipAt = { edge: "top" | "bottom"; side: "left" | "right"; offset: number };
export type Hung = { at: ChipAt; rect: Rect };
type Chip = { w: number; h: number };

/** Where each chip would rather hang: the zones over the top-left corner, a change under the bottom-right. */
const CHIP_CORNERS: Record<"zones" | "change", [ChipAt["edge"], ChipAt["side"]][]> = {
  zones: [["top", "left"], ["top", "right"], ["bottom", "left"], ["bottom", "right"]],
  change: [["bottom", "right"], ["bottom", "left"], ["top", "right"], ["top", "left"]],
};
/** How far in from the tile's side a chip hangs at a corner, how far it overlaps the edge, how far a line keeps from it. */
const CHIP_IN = 10;
const CHIP_OVER = 2;
const CHIP_CLEAR = 4;
/** A chip slid along an edge moves this much at a time, and keeps at least this much of itself over its tile. */
const CHIP_STEP = 4;
const CHIP_HOLD = 24;

/**
 * Where a tile's chips hang (its zones, what changed), so an arrowhead or a step number never sits on
 * one: at a corner no line reaches or passes; with a line at every corner, slid along an edge to the
 * nearest clear place, over the tile if it can. Never on the other chip or on what `keepOff` holds
 * (the tile's dot, the tiles and box names around). With no clear place, each takes its first corner
 * clear of those.
 */
export function chipCorners(tile: Rect, chips: { zones?: Chip; change?: Chip }, lines: Point[][], keepOff: Rect[] = []): { zones?: Hung; change?: Hung } {
  const yOf = (edge: ChipAt["edge"], chip: Chip) => (edge === "top" ? tile.y + CHIP_OVER - chip.h : tile.y + tile.h - CHIP_OVER);
  const corner = (chip: Chip, [edge, side]: [ChipAt["edge"], ChipAt["side"]]): Hung => ({
    at: { edge, side, offset: CHIP_IN },
    rect: { x: side === "left" ? tile.x + CHIP_IN : tile.x + tile.w - CHIP_IN - chip.w, y: yOf(edge, chip), w: chip.w, h: chip.h },
  });
  // Out past a side, a chip is held by its inner side: an estimate wider than drawn grows away from the tile.
  const slid = (chip: Chip, edge: ChipAt["edge"], x: number): Hung => {
    const side = x < tile.x ? "right" : x + chip.w > tile.x + tile.w ? "left" : x + chip.w / 2 <= tile.x + tile.w / 2 ? "left" : "right";
    return { at: { edge, side, offset: side === "left" ? x - tile.x : tile.x + tile.w - x - chip.w }, rect: { x, y: yOf(edge, chip), w: chip.w, h: chip.h } };
  };
  const touches = (r: Rect, a: Point, b: Point) =>
    Math.max(Math.min(a.x, b.x), r.x - CHIP_CLEAR) <= Math.min(Math.max(a.x, b.x), r.x + r.w + CHIP_CLEAR) &&
    Math.max(Math.min(a.y, b.y), r.y - CHIP_CLEAR) <= Math.min(Math.max(a.y, b.y), r.y + r.h + CHIP_CLEAR);
  const reached = (r: Rect) => lines.some((pts) => pts.slice(1).some((p, i) => touches(r, pts[i], p)));
  const apart = (r: Rect, o: Rect) => r.x + r.w <= o.x || o.x + o.w <= r.x || r.y + r.h <= o.y || o.y + o.h <= r.y;
  const steps = (from: number, to: number) => Array.from({ length: Math.max(0, Math.floor((to - from) / CHIP_STEP) + 1) }, (_, i) => from + i * CHIP_STEP);

  const hung: { zones?: Hung; change?: Hung } = {};
  for (const which of ["zones", "change"] as const) {
    const chip = chips[which];
    if (!chip) continue;
    const taken = [...keepOff, ...Object.values(hung).map((h) => h.rect)];
    const corners = CHIP_CORNERS[which].map((c) => corner(chip, c));
    const home = corners[0].rect.x;
    const edges = [...new Set(CHIP_CORNERS[which].map(([edge]) => edge))];
    const over = steps(tile.x, tile.x + tile.w - chip.w).sort((a, b) => Math.abs(a - home) - Math.abs(b - home));
    const out = steps(tile.x - chip.w + CHIP_HOLD, tile.x + tile.w - CHIP_HOLD)
      .filter((x) => x < tile.x || x > tile.x + tile.w - chip.w)
      .sort((a, b) => Math.abs(a - home) - Math.abs(b - home));
    const slides = [...edges.flatMap((e) => over.map((x) => slid(chip, e, x))), ...edges.flatMap((e) => out.map((x) => slid(chip, e, x)))];
    const fits = (h: Hung) => taken.every((t) => apart(h.rect, t));
    hung[which] = [...corners, ...slides].find((h) => fits(h) && !reached(h.rect)) ?? corners.find(fits) ?? corners[0];
  }
  return hung;
}

/** Where each placed item's top-left corner is on the diagram, its boxes' offsets added. */
export function originsOf(l: Layout): (id: string) => { x: number; y: number } {
  const byId = new Map(l.placed.map((pl) => [pl.item.id, pl]));
  const origin = new Map<string, { x: number; y: number }>();
  const abs = (id: string): { x: number; y: number } => {
    const known = origin.get(id);
    if (known) return known;
    const pl = byId.get(id)!;
    const parent = pl.parent ? abs(pl.parent) : { x: 0, y: 0 };
    const at = { x: parent.x + pl.x, y: parent.y + pl.y };
    origin.set(id, at);
    return at;
  };
  return abs;
}

/** A box's name (Region, VPC, subnets) sits in its top-left corner, at the readable scale up to 1.35 (styles.css). */
export function boxNamesOf(l: Layout, k: number): Rect[] {
  const abs = originsOf(l);
  const s = Math.min(k, 1.35);
  return l.placed.flatMap((pl) => (pl.item.kind === "box" ? [{ ...abs(pl.item.id), w: Math.min(pl.w, (pl.item.label.length * 8 + 28) * s), h: 28 * s }] : []));
}

/** The dot on a tile's top-right corner, centred 1px in from it (styles.css: 12px, 5px out), at scale `k`. */
export const dotOn = (at: { x: number; y: number }, w: number, k: number): Rect => ({ x: at.x + w - 1 - 6 * k, y: at.y + 1 - 6 * k, w: 12 * k, h: 12 * k });

/** Where each tile's chips hang at scale `k`, as they grow with it (styles.css): on corners no line reaches. */
export function chipsOn(l: Layout, k: number, signals: Map<string, TileSignal>): Map<string, { zones?: Hung; change?: Hung }> {
  const abs = originsOf(l);
  const lines = [...l.routes.values()];
  // What a chip slid along an edge must keep off: the other components and the boxes' names.
  const others = l.placed.filter((pl) => pl.item.kind !== "box").map((pl) => ({ id: pl.item.id, ...abs(pl.item.id), w: pl.w, h: pl.h }));
  const names = boxNamesOf(l, k);
  const out = new Map<string, { zones?: Hung; change?: Hung }>();
  for (const pl of l.placed) {
    const s = signals.get(pl.item.id);
    const zones = pl.item.kind === "tile" && pl.item.zones ? { w: (12 + pl.item.zones.length * 6) * k, h: 16 * k } : undefined;
    const change = s?.change ? { w: (14 + (s.change === "new" ? 3 : 7) * 7) * k, h: 14 * k } : undefined;
    if (!zones && !change) continue;
    const at = abs(pl.item.id);
    const tile = { ...at, w: pl.w, h: pl.h };
    const reach = Math.max(zones?.w ?? 0, change?.w ?? 0) + 32;
    const near = (r: Rect) => r.x < tile.x + tile.w + reach && tile.x - reach < r.x + r.w && r.y < tile.y + tile.h + reach && tile.y - reach < r.y + r.h;
    const keepOff = [...(s?.level ? [dotOn(at, pl.w, k)] : []), ...others.filter((o) => o.id !== pl.item.id && near(o)), ...names.filter(near)];
    // Only the lines that come near can reach a chip: on a big account the rest would cost every candidate.
    const nearby = lines.filter((pts) => pts.slice(1).some((p, i) => near({ x: Math.min(p.x, pts[i].x), y: Math.min(p.y, pts[i].y), w: Math.abs(p.x - pts[i].x), h: Math.abs(p.y - pts[i].y) })));
    out.set(pl.item.id, chipCorners(tile, { zones, change }, nearby, keepOff));
  }
  return out;
}

/** Where each step number and label sits at scale `k`: on its own line, clear of the components, their chips and each other. */
export function marksOn(
  l: Layout,
  lines: { l: { id: string; verbs: string[] }; on: boolean; label: boolean; badges: number[] }[],
  k: number,
  signals: Map<string, TileSignal>,
  chips: Map<string, { zones?: Hung; change?: Hung }>,
): Map<string, { x: number; y: number }> {
  const abs = originsOf(l);
  const tiles: Rect[] = l.placed.filter((pl) => pl.item.kind !== "box").flatMap((pl) => {
    const at = abs(pl.item.id);
    const hung = chips.get(pl.item.id);
    const dot = signals.get(pl.item.id)?.level ? [dotOn(at, pl.w, k)] : [];
    return [{ ...at, w: pl.w, h: pl.h }, ...[hung?.zones, hung?.change].flatMap((h) => (h ? [h.rect] : [])), ...dot];
  });
  const boxNames = boxNamesOf(l, k);
  const numbers: Mark[] = lines
    .filter((x) => x.badges.length)
    .sort((a, b) => Math.min(...a.badges) - Math.min(...b.badges))
    .map((x) => {
      const text = x.badges.join(", ");
      return { id: x.l.id, pts: l.routes.get(x.l.id) ?? [], w: (18 + text.length * 7) * k, h: 22 * k, prefer: "start" as const };
    });
  const labels: Mark[] = lines
    .filter((x) => x.label && !x.badges.length)
    .map((x) => {
      const text = x.l.verbs.join(", ");
      return { id: x.l.id, pts: l.routes.get(x.l.id) ?? [], w: (12 + text.length * 6.2) * k, h: 18 * k, prefer: "end" as const };
    });
  // The lines lit, or all of them when none is: a mark keeps off them so it never hides where one goes.
  const anyOn = lines.some((x) => x.on);
  const drawn = lines.filter((x) => x.on || !anyOn).map((x) => ({ id: x.l.id, pts: l.routes.get(x.l.id) ?? [] }));
  return placeMarks([...numbers, ...labels].filter((m) => m.pts.length > 1), [...tiles, ...boxNames], drawn);
}
