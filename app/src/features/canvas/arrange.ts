// An account drawn by its apps: each app's box is laid out by itself, and the boxes go in rows that
// fill the screen, the internet above them and third parties below. Lines between boxes run in the
// channels left between rows and the corridors left between boxes, so none crosses a box it isn't about.
import type { CanvasBox, CanvasItem, CanvasLine, CanvasModel } from "../../domain";
import { TILE, elkLayout, type Gate, type Layout, type LayoutOptions, type Placed, type Point } from "./elk";

/** How much wider than tall the diagram's area is: apps go in the rows that fill it best. */
const VIEW_RATIO = 1.5;
/** Between two boxes, and between two rows of them. */
const GAP = 24;
/** Between two lines side by side. */
const TRACK = 14;
/** What the cloud leaves around its rows: on top, the band its name sits in. */
const CLOUD = { top: 48, side: 18, bottom: 20 };

/** The cloud of an account drawn by its apps, if this is one. */
export const cloudOfApps = (m: CanvasModel): CanvasBox | undefined =>
  m.roots.find((r): r is CanvasBox => r.kind === "box" && r.children.length > 1 && r.children.every((c) => c.kind === "box" && c.box === "app"));

/** Boxes in rows, each in the first with room for it, so the whole reads as large as it can on a screen. */
export function arrangeInRows<T extends { w: number; h: number }>(boxes: T[], ratio = VIEW_RATIO): T[][] {
  const widthOf = (row: T[]) => row.reduce((w, b) => w + b.w + GAP, -GAP);
  const fill = (limit: number) =>
    boxes.reduce<T[][]>((rows, b) => {
      const withRoom = rows.find((row) => widthOf([...row, b]) <= limit);
      if (withRoom) withRoom.push(b);
      else rows.push([b]);
      return rows;
    }, []);
  const scaleOf = (rows: T[][]) => Math.min(ratio / Math.max(...rows.map(widthOf)), 1 / rows.reduce((h, row) => h + Math.max(...row.map((b) => b.h)) + GAP, 0));
  const widest = Math.max(...boxes.map((b) => b.w));
  const all = widthOf(boxes);
  // From the widest box alone to all of them side by side, in steps finer than a box.
  const candidates = Array.from({ length: 25 }, (_, i) => fill(widest + ((all - widest) * i) / 24));
  // Of two that read as large, the one with fewer rows.
  return candidates.reduce((best, rows) => (scaleOf(rows) >= scaleOf(best) ? rows : best), candidates[0] ?? []);
}

/** What goes in a row: an app's box with what is in it, or a tile outside the cloud. */
interface Block {
  item: CanvasItem;
  w: number;
  h: number;
  x: number;
  y: number;
  /** What an app's box holds, placed inside it. */
  inside: Placed[];
  /** The stretches of its lines inside it, from its own corner. */
  routes: Map<string, Point[]>;
}

/** A line between two blocks: the rows it leaves and reaches, and the x it has in each channel it goes through. */
interface Trip {
  line: CanvasLine;
  from: Block;
  to: Block;
  down: boolean;
  /** The rows it goes past, each through one of the corridors between that row's blocks. */
  past: { row: number; corridor: number; x: number }[];
}

/** One stretch across a channel: where it comes in and goes out, by the channel's top or its bottom. */
interface Stretch {
  trip: Trip;
  ends: [End, End];
  track: number;
}
interface End {
  x: number;
  top: boolean;
}

export async function arrange(m: CanvasModel, opts: LayoutOptions): Promise<Layout> {
  const cloud = cloudOfApps(m)!;
  const at = m.roots.indexOf(cloud);
  const home = new Map<string, Block>();
  const apart = (item: CanvasItem): Block => ({ item, w: TILE.w, h: TILE.h, x: 0, y: 0, inside: [], routes: new Map() });
  const above = m.roots.slice(0, at).map(apart);
  const below = m.roots.slice(at + 1).map(apart);
  const apps = await Promise.all(cloud.children.map((c) => appBlock(m, c as CanvasBox, opts)));
  for (const b of [...above, ...below]) home.set(b.item.id, b);
  for (const b of apps) for (const c of (b.item as CanvasBox).children) home.set(c.id, b);

  const rows = [above, ...arrangeInRows(apps), below];
  const rowOf = new Map(rows.flatMap((row, i) => row.map((b) => [b, i] as const)));
  const trips = m.lines.flatMap((line): Trip[] => {
    const [from, to] = [home.get(line.from), home.get(line.to)];
    if (!from || !to || from === to) return [];
    const [a, b] = [rowOf.get(from)!, rowOf.get(to)!];
    const down = b > a;
    // Down, past the rows in between; up or beside, past its own row and up to the one it reaches.
    const between = down ? Array.from({ length: b - a - 1 }, (_, i) => a + 1 + i) : Array.from({ length: a - b + 1 }, (_, i) => a - i);
    return [{ line, from, to, down, past: between.map((row) => ({ row, corridor: 0, x: 0 })) }];
  });

  const width = placeAcross(rows, trips);
  const channels = rows.map((_, i) => channelBelow(i, trips, rowOf));
  const { cloudBox, tops } = placeDown(rows, channels);
  const routes = routesOf(m, trips, channels, tops, apps, rowOf);

  const placed: Placed[] = [
    ...above.map(rootTile),
    { item: cloud, depth: 0, x: 0, y: cloudBox.y, w: width, h: cloudBox.h },
    ...apps.flatMap((b) => [{ item: b.item, parent: cloud.id, depth: 1, x: b.x, y: b.y - cloudBox.y, w: b.w, h: b.h }, ...b.inside]),
    ...below.map(rootTile),
  ];
  return { placed, routes };
}

const rootTile = (b: Block): Placed => ({ item: b.item, depth: 0, x: b.x, y: b.y, w: b.w, h: b.h });

/** An app's box laid out by itself, its lines to the rest of the account as far as its edge. */
async function appBlock(m: CanvasModel, box: CanvasBox, opts: LayoutOptions): Promise<Block> {
  const mine = new Set(box.children.map((c) => c.id));
  const lines = m.lines.filter((l) => mine.has(l.from) && mine.has(l.to));
  const gates = m.lines.flatMap((line): Gate[] => (mine.has(line.from) === mine.has(line.to) ? [] : [{ line, box: box.id, way: mine.has(line.to) ? "in" : "out" }]));
  const l = await elkLayout({ ...m, roots: [box], lines }, opts, gates);
  const own = l.placed.find((p) => p.item.id === box.id)!;
  const routes = new Map([...l.routes].map(([id, pts]) => [id, pts.map((p) => ({ x: p.x - own.x, y: p.y - own.y }))]));
  return { item: box, w: own.w, h: own.h, x: 0, y: 0, inside: l.placed.filter((p) => p !== own).map((p) => ({ ...p, depth: p.depth + 1 })), routes };
}

/** Where a line meets the edge of a block: an app's gate, as laid out; a tile's, spread over it later (`spread`). */
const edgeX = (b: Block, line: CanvasLine, way: "in" | "out") => {
  const pts = b.routes.get(line.id);
  return b.x + (pts ? pts[way === "in" ? 0 : pts.length - 1].x : b.w / 2);
};

/** Puts each row's blocks side by side, in the middle, with room between them for the lines that go past. Returns the width. */
function placeAcross(rows: Block[][], trips: Trip[]): number {
  const passing = (row: number, corridor: number) => trips.flatMap((t) => t.past.filter((p) => p.row === row && p.corridor === corridor).map((p) => ({ t, p })));
  const room = (row: number, corridor: number) => {
    const n = passing(row, corridor).length;
    const least = corridor === 0 || corridor === rows[row].length ? CLOUD.side : GAP;
    return n ? Math.max(least, (n + 1) * TRACK) : least;
  };
  const place = () => {
    const widths = rows.map((row, i) => row.reduce((w, b, c) => w + b.w + room(i, c), row.length ? room(i, row.length) : 0));
    const width = Math.max(...widths);
    rows.forEach((row, i) => {
      let x = (width - widths[i]) / 2;
      row.forEach((b, c) => {
        x += room(i, c);
        b.x = Math.round(x);
        x += b.w;
      });
    });
    return width;
  };
  const corridorX = (row: number, c: number): [number, number] => {
    const blocks = rows[row];
    return [c === 0 ? blocks[0].x - room(row, 0) : blocks[c - 1].x + blocks[c - 1].w, c === blocks.length ? blocks[c - 1].x + blocks[c - 1].w + room(row, c) : blocks[c].x];
  };

  // Each line goes past a row by the corridor nearest to where it goes, seen with the rows as they would be without lines.
  place();
  for (const t of trips) {
    const goal = edgeX(t.to, t.line, "in");
    const start = edgeX(t.from, t.line, "out");
    for (const p of t.past) {
      const middles = Array.from({ length: rows[p.row].length + 1 }, (_, c) => corridorX(p.row, c)).map(([a, b]) => (a + b) / 2);
      const cost = (x: number) => Math.abs(x - goal) + Math.abs(x - start) / 4;
      p.corridor = middles.reduce((best, x, c) => (cost(x) < cost(middles[best]) ? c : best), 0);
    }
  }
  const width = place();
  rows.forEach((row, i) => {
    for (let c = 0; row.length && c <= row.length; c++) {
      const [a, b] = corridorX(i, c);
      const here = passing(i, c).sort((p, q) => edgeX(p.t.to, p.t.line, "in") - edgeX(q.t.to, q.t.line, "in"));
      here.forEach(({ p }, n) => (p.x = Math.round(a + ((n + 1) * (b - a)) / (here.length + 1))));
    }
  });
  spread(trips);
  return width;
}

/** A tile's lines leave or reach it side by side, in the order of where they go, so they don't cross at once. */
function spread(trips: Trip[]) {
  for (const way of ["out", "in"] as const) {
    const byTile = new Map<Block, Trip[]>();
    for (const t of trips) {
      const b = way === "out" ? t.from : t.to;
      if (b.item.kind !== "box") byTile.set(b, [...(byTile.get(b) ?? []), t]);
    }
    for (const [b, list] of byTile) {
      const next = (t: Trip) => (way === "out" ? (t.past[0]?.x ?? edgeX(t.to, t.line, "in")) : (t.past[t.past.length - 1]?.x ?? edgeX(t.from, t.line, "out")));
      list
        .sort((p, q) => next(p) - next(q))
        .forEach((t, i) => {
          const x = Math.round(((i + 1) * b.w) / (list.length + 1));
          b.routes.set(t.line.id, way === "out" ? [{ x, y: b.h }] : [{ x, y: 0 }]);
        });
    }
  }
}

/** The x a line has as it goes from channel to channel: its start, each corridor, its end. */
const xsOf = (t: Trip) => [edgeX(t.from, t.line, "out"), ...t.past.map((p) => p.x), edgeX(t.to, t.line, "in")];

/** The stretches of the channel under a row (−1 is the one above the first), each on its own track where they would touch. */
function channelBelow(row: number, trips: Trip[], rowOf: Map<Block, number>): Stretch[] {
  const list = trips.flatMap((trip): Stretch[] => {
    const start = rowOf.get(trip.from)!;
    const i = trip.down ? row - start : start - row;
    const xs = xsOf(trip);
    if (i < 0 || i >= xs.length - 1) return [];
    const first = i === 0;
    const last = i === xs.length - 2;
    // Going down it comes in by the top and leaves by the bottom. Going up, the other way round, except
    // where it leaves its own box, by the bottom, and where it reaches the other, by the top.
    const ends: [End, End] = [
      { x: xs[i], top: trip.down || first },
      { x: xs[i + 1], top: !trip.down && !last },
    ];
    return [{ trip, ends, track: 0 }];
  });
  const across = list.filter((s) => s.ends[0].x !== s.ends[1].x);
  const ordered = leastCrossed(across);
  ordered.forEach((s, i) => {
    const before = ordered.slice(0, i).filter((o) => touch(o, s));
    s.track = before.length ? Math.max(...before.map((o) => o.track)) + 1 : 0;
  });
  return list;
}

const spanOf = (s: Stretch): [number, number] => [Math.min(s.ends[0].x, s.ends[1].x), Math.max(s.ends[0].x, s.ends[1].x)];
const touch = (p: Stretch, q: Stretch) => {
  const [[a, b], [c, d]] = [spanOf(p), spanOf(q)];
  return a < d + TRACK && c < b + TRACK;
};

/** Stretches from top to bottom: never one over another's end at the same place, then with few crossings. */
function leastCrossed(list: Stretch[]): Stretch[] {
  const within = (x: number, [a, b]: [number, number]) => x > a && x < b;
  const downs = (s: Stretch) => s.ends.filter((e) => !e.top);
  const ups = (s: Stretch) => s.ends.filter((e) => e.top);
  // What leaves by the bottom and what comes in by the top at the same x run over each other when the first is above.
  const overlaps = (upper: Stretch, lower: Stretch) => downs(upper).some((d) => ups(lower).some((u) => Math.abs(d.x - u.x) < TRACK / 2));
  const crossed = (upper: Stretch, lower: Stretch) => downs(upper).filter((e) => within(e.x, spanOf(lower))).length + ups(lower).filter((e) => within(e.x, spanOf(upper))).length;
  let left = [...list].sort((p, q) => spanOf(p)[0] - spanOf(q)[0]);
  const out: Stretch[] = [];
  while (left.length) {
    const free = left.filter((s) => !left.some((o) => o !== s && overlaps(s, o)));
    const cost = (s: Stretch) => left.reduce((sum, o) => (o === s ? sum : sum + crossed(s, o) - crossed(o, s)), 0);
    const next = (free.length ? free : left).reduce((best, s) => (cost(s) < cost(best) ? s : best));
    out.push(next);
    left = left.filter((s) => s !== next);
  }
  return out;
}

const heightOf = (channel: Stretch[]) => {
  const across = channel.filter((s) => s.ends[0].x !== s.ends[1].x);
  return across.length ? 2 * GAP + Math.max(...across.map((s) => s.track)) * TRACK : GAP;
};

/** Puts each row under the channel above it, and the cloud around the rows of apps. Says where each channel starts. */
function placeDown(rows: Block[][], channels: Stretch[][]): { cloudBox: { y: number; h: number }; tops: number[] } {
  let y = 0;
  const tops: number[] = [];
  const channel = (i: number) => {
    tops[i] = y;
    y += heightOf(channels[i]);
  };
  const put = (row: Block[]) => {
    row.forEach((b) => (b.y = y));
    y += Math.max(0, ...row.map((b) => b.h));
  };
  const last = rows.length - 1;
  put(rows[0]);
  if (rows[0].length) channel(0);
  const top = y;
  y += CLOUD.top;
  // Nothing above the cloud, but something turns back down over its first row.
  if (!rows[0].length && channels[0].length) channel(0);
  for (let i = 1; i < last; i++) {
    put(rows[i]);
    // Under the last row, only what turns back up or goes on to a third party needs room.
    if (i < last - 1 || channels[i].length) channel(i);
  }
  y += CLOUD.bottom;
  const h = y - top;
  y += GAP * 2;
  put(rows[last]);
  return { cloudBox: { y: top, h }, tops };
}

/** Every line's whole route: inside the boxes as laid out, and between them by its corridors and tracks. */
function routesOf(m: CanvasModel, trips: Trip[], channels: Stretch[][], tops: number[], apps: Block[], rowOf: Map<Block, number>): Map<string, Point[]> {
  const routes = new Map<string, Point[]>();
  const moved = (b: Block, id: string) => (b.routes.get(id) ?? []).map((p) => ({ x: b.x + p.x, y: b.y + p.y }));
  for (const b of apps) for (const l of m.lines) if (b.routes.has(l.id) && !trips.some((t) => t.line === l)) routes.set(l.id, moved(b, l.id));
  for (const t of trips) {
    const start = rowOf.get(t.from)!;
    const xs = xsOf(t);
    const across = xs.slice(1).flatMap((x, i) => {
      const row = t.down ? start + i : start - i;
      const s = channels[row].find((c) => c.trip === t)!;
      const y = tops[row] + GAP + s.track * TRACK;
      return [{ x: xs[i], y }, { x, y }];
    });
    routes.set(t.line.id, tidy([...moved(t.from, t.line.id), ...across, ...moved(t.to, t.line.id)]));
  }
  return routes;
}

/** The same route without the points it goes straight through. */
function tidy(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const [a, b] = out.slice(-2);
    const same = out.length > 0 && out[out.length - 1].x === p.x && out[out.length - 1].y === p.y;
    if (same) continue;
    if (out.length > 1 && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) out.pop();
    out.push({ x: p.x, y: p.y });
  }
  return out;
}
