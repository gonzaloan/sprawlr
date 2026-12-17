import type { Point } from "./layout";

/** More bends than this and a route reads as a maze: it is drawn softer, behind the rest. */
const MAX_BENDS = 6;

/** Whether a route turns back on itself vertically: it leaves downwards and arrives from above. */
const wraps = (pts: Point[]) => {
  const ys = pts.map((p) => p.y);
  const down = ys.every((y, i) => i === 0 || y >= ys[i - 1] - 1);
  const up = ys.every((y, i) => i === 0 || y <= ys[i - 1] + 1);
  return !down && !up;
};

/**
 * Whether a route goes the long way: many bends, or one that wraps around to climb back up. It still
 * follows its route around the boxes, never across one, but with wide rounded corners, so it reads as
 * a line and not as a dashed box (a group).
 */
export const detour = (pts: Point[]) => pts.length - 2 > MAX_BENDS || wraps(pts);

/** How round a detour's corners are drawn. */
export const DETOUR_CORNER = 26;

/** Orthogonal path through ELK's bend points, with softened corners. */
export function routePath(pts: Point[], r = 8): string {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const k1 = Math.min(r, Math.hypot(b.x - a.x, b.y - a.y) / 2);
    const k2 = Math.min(r, Math.hypot(c.x - b.x, c.y - b.y) / 2);
    const p1 = { x: b.x - Math.sign(b.x - a.x) * k1, y: b.y - Math.sign(b.y - a.y) * k1 };
    const p2 = { x: b.x + Math.sign(c.x - b.x) * k2, y: b.y + Math.sign(c.y - b.y) * k2 };
    d += ` L ${p1.x} ${p1.y} Q ${b.x} ${b.y} ${p2.x} ${p2.y}`;
  }
  const z = pts[pts.length - 1];
  return `${d} L ${z.x} ${z.y}`;
}

/**
 * Where a step's number goes: on the line just after it leaves its source, the way AWS reference
 * architectures number their arrows, so each number reads with the component it starts from.
 */
export function stepPoint(pts: Point[], offset = 22): Point {
  let left = offset;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= left) return { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len };
    left -= len;
  }
  return pts[pts.length - 1];
}

/** The middle of the longest segment: where a label is least likely to sit on something else. */
export function badgePoint(pts: Point[]): Point {
  let best = { len: -1, x: pts[0].x, y: pts[0].y };
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > best.len) best = { len, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  return best;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far a line keeps from another it would otherwise run along, and from a component it passes. */
const CLEAR = 8;
const PASS = 4;
/** What crossing another line costs a climbing route, in units of its length. */
const CROSSING = 40;
/** At most this many ways up are tried for one climbing line: on a big account the first clean ones are as good. */
const MOST_TRIED = 4000;

type Segment = [Point, Point];
const segmentsOf = (pts: Point[]): Segment[] => pts.slice(1).map((b, i) => [pts[i], b]);
const vertical = ([a, b]: Segment) => Math.abs(a.x - b.x) < 0.5;
const span = (u: number, v: number) => [Math.min(u, v), Math.max(u, v)];
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const same = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const through = ([a, b]: Segment, r: Rect) =>
  Math.max(a.x, b.x) > r.x - PASS && Math.min(a.x, b.x) < r.x + r.w + PASS && Math.max(a.y, b.y) > r.y - PASS && Math.min(a.y, b.y) < r.y + r.h + PASS;
/** Two segments side by side, close enough to read as one line. */
const alongside = (s: Segment, t: Segment) => {
  if (vertical(s) !== vertical(t)) return false;
  const [k, along] = vertical(s) ? (["x", "y"] as const) : (["y", "x"] as const);
  if (Math.abs(s[0][k] - t[0][k]) >= CLEAR) return false;
  const [a0, a1] = span(s[0][along], s[1][along]);
  const [b0, b1] = span(t[0][along], t[1][along]);
  return Math.max(a0, b0) < Math.min(a1, b1);
};
const cross = (s: Segment, t: Segment) => {
  if (vertical(s) === vertical(t)) return false;
  const [v, h] = vertical(s) ? [s, t] : [t, s];
  const [x0, x1] = span(h[0].x, h[1].x);
  const [y0, y1] = span(v[0].y, v[1].y);
  return v[0].x > x0 && v[0].x < x1 && h[0].y > y0 && h[0].y < y1;
};
const length = (pts: Point[]) => segmentsOf(pts).reduce((n, [a, b]) => n + Math.abs(b.x - a.x) + Math.abs(b.y - a.y), 0);

/**
 * A route for a line a loop makes climb back up, from the top of `from` into the bottom of `to` above
 * it: straight, or with one jog sideways in a free row, passing no component in `around` and running
 * along none of `lines`. Laid out as every other line, it would leave downwards and wrap around all
 * between, reading as the edge of a box. Null when `to` isn't above or no clean way up exists.
 */
export function climbStraight(from: Rect, to: Rect, around: Rect[], lines: Point[][]): Point[] | null {
  const [bottom, top] = [to.y + to.h, from.y];
  if (bottom + 2 * CLEAR > top) return null;
  // Only what lies between the two can be in the way.
  const left = Math.min(from.x, to.x) - CLEAR;
  const between = { x: left, y: bottom - CLEAR, w: Math.max(from.x + from.w, to.x + to.w) + CLEAR - left, h: top - bottom + 2 * CLEAR };
  const obstacles = around.filter((r) => !same(r, from) && !same(r, to) && overlaps(r, between));
  const others = lines.flatMap(segmentsOf).filter((t) => through(t, between));
  const clear = (s: Segment) => !obstacles.some((r) => through(s, r)) && !others.some((t) => alongside(s, t));
  const crossings = (pts: Point[]) => segmentsOf(pts).reduce((n, s) => n + others.filter((t) => cross(s, t)).length, 0);
  // One grid for both ends, so two components that overlap are joined straight up however their edges line up.
  const xs = (r: Rect) => {
    const out: number[] = [];
    for (let x = Math.ceil((r.x + 12) / CLEAR) * CLEAR; x <= r.x + r.w - 12; x += CLEAR) out.push(x);
    return out;
  };
  // How high a line leaving `from` at x goes clear, and how low one coming into `to` at x does: a jog fits between.
  const rows: number[] = [];
  for (let y = bottom + 12; y <= top - 12; y += PASS) rows.push(y);
  // A stretch clear up to a row is clear up to any row nearer: the first clear row is found by halving.
  const firstClear = (ok: (y: number) => boolean, order: number[]) => {
    let [lo, hi] = [0, order.length];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (ok(order[m])) hi = m;
      else lo = m + 1;
    }
    return lo < order.length ? order[lo] : undefined;
  };
  const highest = (x: number) => firstClear((y) => clear([{ x, y: top }, { x, y }]), rows) ?? Infinity;
  const lowest = (x: number) => firstClear((y) => clear([{ x, y: bottom }, { x, y }]), [...rows].reverse()) ?? -Infinity;
  const ups = new Map(xs(from).map((x) => [x, highest(x)]));
  const downs = new Map(xs(to).map((x) => [x, lowest(x)]));

  // Every way up is as long as the rows between plus its jog: the shortest jogs are weighed first.
  const pairs = [...ups.keys()].flatMap((a) => [...downs.keys()].map((b) => [a, b] as const)).sort((p, q) => Math.abs(p[0] - p[1]) - Math.abs(q[0] - q[1]));
  let best: Point[] | null = null;
  let least = Infinity;
  let tried = 0;
  const weigh = (pts: Point[]) => {
    const cost = length(pts) + CROSSING * crossings(pts);
    if (cost < least) [best, least] = [pts, cost];
    return cost === length(pts);
  };
  for (const [a, b] of pairs) {
    if (top - bottom + Math.abs(a - b) >= least || tried >= MOST_TRIED) break;
    if (a === b) {
      tried += 1;
      const pts = [{ x: a, y: top }, { x: b, y: bottom }];
      if (clear([pts[0], pts[1]])) weigh(pts);
      continue;
    }
    const [lo, hi] = [ups.get(a)!, downs.get(b)!];
    // From the middle of the free rows outwards: just above the component it leaves is where arrows come in.
    const mid = (lo + hi) / 2;
    const free = rows.filter((y) => y >= lo && y <= hi).sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid));
    for (const y of free) {
      if (tried++ >= MOST_TRIED) break;
      if (!clear([{ x: a, y }, { x: b, y }])) continue;
      if (weigh([{ x: a, y: top }, { x: a, y }, { x: b, y }, { x: b, y: bottom }])) break;
    }
  }
  return best;
}

/** A step's number or a line's label, `w` by `h`, to sit on its own line. */
export interface Mark {
  id: string;
  pts: Point[];
  w: number;
  h: number;
  /** A number reads with the component its line leaves; a label with the arrow it names. */
  prefer: "start" | "end";
}

const STEP = 6;
/** How much worse a mark beside its own line is on another line than on a component. */
const BESIDE_ON_A_LINE = 10;
const GAP = 4;

/** Points along a line as it is drawn, from its source. */
function along(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = 0; d < len; d += STEP) out.push({ x: a.x + ((b.x - a.x) * d) / len, y: a.y + ((b.y - a.y) * d) / len });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** How much of `r` a mark centred at `p` covers, with a little air around it. */
const covers = (p: Point, m: Mark, r: Rect) =>
  Math.max(0, Math.min(p.x + m.w / 2 + GAP, r.x + r.w) - Math.max(p.x - m.w / 2 - GAP, r.x)) *
  Math.max(0, Math.min(p.y + m.h / 2 + GAP, r.y + r.h) - Math.max(p.y - m.h / 2 - GAP, r.y));

/** The thin box each straight piece of a line takes. */
const segments = (pts: Point[]): Rect[] =>
  pts.slice(1).map((b, i) => {
    const a = pts[i];
    return { x: Math.min(a.x, b.x) - 1, y: Math.min(a.y, b.y) - 1, w: Math.abs(b.x - a.x) + 2, h: Math.abs(b.y - a.y) + 2 };
  });

/**
 * Where each number and label sits: on its own line, as close to the end it prefers as it can be
 * without covering a component, another mark or another of `lines`. Earlier marks get the better places.
 */
export function placeMarks(marks: Mark[], tiles: Rect[], lines: { id: string; pts: Point[] }[] = []): Map<string, Point> {
  const taken: Rect[] = [];
  const out = new Map<string, Point>();
  const others = lines.map((l) => ({ id: l.id, boxes: segments(l.pts) }));
  for (const m of marks) {
    const end = m.pts[m.pts.length - 1];
    // Clear of the arrowhead, which sits on the line's last few pixels.
    const samples = along(m.pts).filter((p) => Math.hypot(p.x - end.x, p.y - end.y) >= m.h / 2 + 10);
    if (m.prefer === "end") samples.reverse();
    if (!samples.length) continue;
    // Covering a component or a mark hides a name or a number; crossing a line only hides a stretch of it.
    const hard = (p: Point) => tiles.reduce((c, r) => c + 2 * covers(p, m, r), 0) + taken.reduce((c, r) => c + covers(p, m, r), 0);
    const crossed = others.filter((l) => l.id !== m.id).flatMap((l) => l.boxes);
    const crossing = (p: Point) => crossed.reduce((c, r) => c + covers(p, m, r), 0);
    const soft = (p: Point) => crossing(p) / 10;
    // The nearest free spot; with none, the one that covers least.
    let at = samples[0];
    let least = Infinity;
    let blocked = Infinity;
    for (const p of samples) {
      const h = hard(p);
      const c = h + soft(p);
      if (c < least) [at, least, blocked] = [p, c, h];
      if (c === 0) break;
    }
    // No spot on the line clear of the components (two stacked close): beside it, rather than on a name.
    // Beside it, a mark on another line reads as that line's: worse than nudging a component.
    if (blocked > 0) {
      const cost = (p: Point) => hard(p) + BESIDE_ON_A_LINE * crossing(p);
      const [dx, dy] = [m.w / 2 + 6, m.h / 2 + 6];
      for (const p of samples)
        for (const [x, y] of [[dx, 0], [-dx, 0], [0, dy], [0, -dy]]) {
          const q = { x: p.x + x, y: p.y + y };
          const c = cost(q) + 1;
          if (c < least) [at, least] = [q, c];
        }
    }
    taken.push({ x: at.x - m.w / 2, y: at.y - m.h / 2, w: m.w, h: m.h });
    out.set(m.id, at);
  }
  return out;
}
