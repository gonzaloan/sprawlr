import type { Point } from "./layout";

/** More bends than this and a route reads as a maze: it is drawn as one curve. Fewer stay
 *  orthogonal, so a line goes around the boxes it doesn't belong to instead of through them. */
const MAX_BENDS = 6;

/**
 * Whether a route would read as a box rather than a line: too many bends, or a line that has to
 * climb back up (it leaves downwards and arrives from above, so it would draw a dashed rectangle,
 * which an AWS diagram reads as a group).
 */
export const detour = (pts: Point[]) => pts.length - 2 > MAX_BENDS || pts[pts.length - 1].y < pts[0].y;

/** The control points of a curve straight from one end to the other, leaving downwards and arriving from above. */
function curve(pts: Point[]): [Point, Point, Point, Point] {
  const a = pts[0];
  const z = pts[pts.length - 1];
  const pull = Math.max(40, Math.abs(z.y - a.y) / 2);
  return [a, { x: a.x, y: a.y + pull }, { x: z.x, y: z.y - pull }, z];
}

export function curvePath(pts: Point[]): string {
  const [a, b, c, z] = curve(pts);
  return `M ${a.x} ${a.y} C ${b.x} ${b.y} ${c.x} ${c.y} ${z.x} ${z.y}`;
}

/** A point on that curve, `t` of the way along (0 at the source). */
export function curvePoint(pts: Point[], t: number): Point {
  const [a, b, c, z] = curve(pts);
  const u = 1 - t;
  const at = (k: "x" | "y") => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * z[k];
  return { x: at("x"), y: at("y") };
}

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
