import { describe, expect, it } from "vitest";
import { climbStraight, detour, placeMarks, type Mark, type Rect } from "./route";

const p = (x: number, y: number) => ({ x, y });

describe("how a route is drawn", () => {
  it("stays orthogonal while it reads as a line going down", () => {
    expect(detour([p(0, 0), p(0, 40), p(80, 40), p(80, 120)])).toBe(false);
  });

  it("is a curve when it winds through more than six bends", () => {
    const winding = [p(0, 0), ...Array.from({ length: 7 }, (_, i) => p(i % 2 ? 40 : 0, 20 * (i + 1))), p(0, 200)];
    expect(detour(winding)).toBe(true);
  });

  it("is a curve when it has to wrap around to climb back up: as a dashed rectangle it would read as a group", () => {
    expect(detour([p(0, 200), p(0, 220), p(-60, 220), p(-60, 20), p(40, 20), p(40, 40)])).toBe(true);
  });

  it("stays a line when it climbs straight up", () => {
    expect(detour([p(0, 200), p(0, 120), p(80, 120), p(80, 40)])).toBe(false);
  });
});

describe("a line that climbs back up", () => {
  const box = (x: number, y: number): Rect => ({ x, y, w: 176, h: 50 });
  const from = box(0, 400);
  const crosses = (pts: { x: number; y: number }[], r: Rect) =>
    pts.slice(1).some((b, i) => {
      const a = pts[i];
      return Math.max(a.x, b.x) > r.x && Math.min(a.x, b.x) < r.x + r.w && Math.max(a.y, b.y) > r.y && Math.min(a.y, b.y) < r.y + r.h;
    });

  it("goes straight up from the top of its component into the bottom of the one above", () => {
    const to = box(40, 100);
    const pts = climbStraight(from, to, [from, to], [])!;
    expect(pts).toHaveLength(2);
    expect(pts[0].y).toBe(400);
    expect(pts[1].y).toBe(150);
    expect(pts[0].x).toBe(pts[1].x);
  });

  it("goes straight up between two components that overlap, however their edges line up", () => {
    for (const x of [3, 14, 41]) {
      const to = box(x, 100);
      const pts = climbStraight(from, to, [from, to], [])!;
      expect(pts).toHaveLength(2);
      expect(pts[0].x).toBe(pts[1].x);
    }
  });

  it("leaves out the two components it joins however they are passed, as copies or the same objects", () => {
    const to = box(40, 100);
    expect(climbStraight(from, to, [{ ...from }, { ...to }], [])).toHaveLength(2);
  });

  it("jogs in the middle of the free rows, away from the arrows coming into the component it leaves", () => {
    const to = box(400, 100);
    const between = box(0, 250);
    const pts = climbStraight(from, to, [from, to, between], [])!;
    expect(pts[1].y).toBeGreaterThan(320);
    expect(pts[1].y).toBeLessThan(370);
  });

  it("jogs sideways in a free row, around a component in the way", () => {
    const to = box(400, 100);
    const between = box(0, 250);
    const pts = climbStraight(from, to, [from, to, between], [])!;
    expect(pts[0]).toMatchObject({ y: 400 });
    expect(pts[pts.length - 1]).toMatchObject({ y: 150 });
    expect(crosses(pts, between)).toBe(false);
    expect(pts.length).toBeLessThanOrEqual(4);
  });

  it("keeps clear of another line rather than run along it", () => {
    const to = box(0, 100);
    const other = [p(88, 150), p(88, 400)];
    const pts = climbStraight(from, to, [from, to], [other])!;
    expect(pts.every((q) => Math.abs(q.x - 88) >= 8)).toBe(true);
  });

  it("gives up when no clean way up exists, so the route laid out stays", () => {
    const to = box(0, 100);
    const wall = { x: -2000, y: 250, w: 4000, h: 50 };
    expect(climbStraight(from, to, [from, to, wall], [])).toBeNull();
  });

  it("only climbs: a component that is not above is left alone", () => {
    expect(climbStraight(from, box(300, 380), [from], [])).toBeNull();
  });
});

describe("where numbers and labels sit", () => {
  const tile = (x: number, y: number) => ({ x, y, w: 150, h: 44 });
  const down = (x: number, from: number, to: number) => [p(x, from), p(x, to)];
  const mark = (id: string, pts: { x: number; y: number }[], prefer: Mark["prefer"], w = 24, h = 24): Mark => ({ id, pts, w, h, prefer });
  const overlaps = (a: { x: number; y: number }, b: { x: number; y: number }, w: number, h: number) => Math.abs(a.x - b.x) < w && Math.abs(a.y - b.y) < h;

  it("puts a step's number on its own line, just after it leaves its component", () => {
    const at = placeMarks([mark("a", down(75, 44, 200), "start")], [tile(0, 0), tile(0, 200)]).get("a")!;
    expect(at.x).toBe(75);
    expect(at.y).toBeGreaterThan(44 + 12);
    expect(at.y).toBeLessThan(122);
  });

  it("keeps the numbers of lines leaving one component apart", () => {
    const marks = [mark("a", down(60, 44, 300), "start"), mark("b", down(70, 44, 300), "start"), mark("c", down(80, 44, 300), "start")];
    const at = placeMarks(marks, [tile(0, 0)]);
    const pts = ["a", "b", "c"].map((id) => at.get(id)!);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(overlaps(pts[i], pts[j], 24, 24)).toBe(false);
  });

  it("never puts one on a tile the line passes", () => {
    const at = placeMarks([mark("a", down(75, 44, 400), "start")], [tile(0, 0), tile(0, 60), tile(0, 400)]).get("a")!;
    expect(at.y < 60 - 12 || at.y > 104 + 12).toBe(true);
  });

  it("sits beside its line when the line has no free spot on it", () => {
    // A short line between two stacked components, too short for the number: beside it, in the
    // gap, rather than on the name of either.
    const marks = [mark("a", down(160, 44, 84), "start", 30, 30)];
    const at = placeMarks(marks, [tile(0, 0), tile(0, 84)]).get("a")!;
    const onTile = [tile(0, 0), tile(0, 84)].some((r) => at.x + 15 > r.x && at.x - 15 < r.x + r.w && at.y + 15 > r.y && at.y - 15 < r.y + r.h);
    expect(onTile).toBe(false);
  });

  it("keeps off the other lines it is drawn with, so it never hides where one goes", () => {
    const across = [p(0, 70), p(300, 70)];
    const at = placeMarks([mark("a", down(75, 44, 400), "start")], [tile(0, 0), tile(0, 400)], [{ id: "b", pts: across }]).get("a")!;
    expect(at.x).toBe(75);
    expect(at.y - 12).toBeGreaterThan(70);
  });

  it("still sits on its line when every spot on it crosses another: a line is no tile", () => {
    const across = [p(0, 60), p(300, 60), p(300, 400)];
    const at = placeMarks([mark("a", down(75, 44, 100), "start")], [tile(0, 0), tile(0, 100)], [
      { id: "b", pts: across },
      { id: "c", pts: [p(0, 80), p(300, 80)] },
    ]).get("a")!;
    expect(at.x).toBe(75);
  });

  it("never sits beside its line on top of another one: it would read as that line's", () => {
    // Its own line has no spot clear of the chip on the component below; beside it, to the left, is
    // clear of every component but on another line. It stays on its own line.
    const chip = { x: 100, y: 74, w: 60, h: 14 };
    const other = { id: "b", pts: [p(74, 44), p(74, 300)] };
    const at = placeMarks([mark("a", down(100, 44, 84), "start", 40, 24)], [{ x: 0, y: 0, w: 300, h: 44 }, chip], [other]).get("a")!;
    expect(Math.abs(at.x - 74)).toBeGreaterThan(20);
  });

  it("puts a label by the arrow it names, not halfway along", () => {
    const at = placeMarks([mark("a", down(75, 44, 400), "end", 60, 18)], [tile(0, 0), tile(0, 400)]).get("a")!;
    expect(at.y).toBeGreaterThan(300);
    expect(at.y).toBeLessThan(400 - 9);
  });
});
