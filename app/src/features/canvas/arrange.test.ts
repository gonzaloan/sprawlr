import { describe, expect, it } from "vitest";
import { buildIndex, canvasModel, type ArchEdge, type ArchNode } from "../../domain";
import { arrangeInRows } from "./arrange";
import { layout, type Layout, type Point } from "./layout";

const node = (id: string, app: string | null, type = "lambda_function"): ArchNode => ({
  id, kind: { type }, name: id, account: "1", region: "us-east-1", parent: null, aliases: [], env: null, tags: {}, attrs: null, health: "unknown",
  app: app ? { value: app, method: "tag", confidence: 1 } : null,
});
const edge = (from: string, to: string): ArchEdge => ({ from, to, kind: "invokes", evidence: [{ kind: "declared", source: "x", detail: null, seen_at: "" }] });

/** Six apps of an entry point, a function and a table each, reached from the internet; two of them talk to another, one to a third party. */
const apps = ["a", "b", "c", "d", "e", "f"];
const account = buildIndex({
  taken_at: "",
  nodes: [node("internet", null, "internet"), node("mail", null, "external_endpoint"), ...apps.flatMap((x) => [node(`${x}1`, x, "api_gateway"), node(`${x}2`, x), node(`${x}3`, x, "dynamo_table")])],
  edges: [...apps.flatMap((x) => [edge("internet", `${x}1`), edge(`${x}1`, `${x}2`), edge(`${x}2`, `${x}3`)]), edge("a2", "f2"), edge("f2", "b2"), edge("c2", "mail")],
});
const model = canvasModel(account, { env: null, flows: [] });

interface Rect { x: number; y: number; w: number; h: number }
function rects(l: Layout): Map<string, Rect> {
  const out = new Map<string, Rect>();
  for (const p of l.placed) {
    const o = p.parent ? out.get(p.parent)! : { x: 0, y: 0 };
    out.set(p.item.id, { x: o.x + p.x, y: o.y + p.y, w: p.w, h: p.h });
  }
  return out;
}
const crosses = (a: Point, b: Point, r: Rect) => Math.min(a.x, b.x) < r.x + r.w && Math.max(a.x, b.x) > r.x && Math.min(a.y, b.y) < r.y + r.h && Math.max(a.y, b.y) > r.y;

describe("rows of apps", () => {
  it("fill the screen, each box in the first row with room for it", () => {
    const box = (id: string, w: number, h = 200) => ({ id, w, h });
    const ids = (boxes: { id: string; w: number; h: number }[]) => arrangeInRows(boxes).map((r) => r.map((b) => b.id));
    expect(ids([box("a", 300), box("b", 300)])).toEqual([["a", "b"]]);
    expect(ids(["a", "b", "c", "d", "e", "f"].map((id) => box(id, 400)))).toEqual([["a", "b"], ["c", "d"], ["e", "f"]]);
    expect(ids([box("wide", 1200), box("b", 300), box("c", 300), box("d", 300)])).toEqual([["wide"], ["b", "c", "d"]]);
    expect(ids([box("big", 700), box("wide", 1000), box("small", 250)])).toEqual([["big", "small"], ["wide"]]);
  });
});

describe("an account drawn by its apps", () => {
  it("is about as wide as a screen, not one long strip, the internet above it and third parties below", async () => {
    const at = rects(await layout(model));
    const cloud = at.get("box:cloud")!;
    expect(cloud.w / cloud.h).toBeGreaterThan(0.8);
    expect(cloud.w / cloud.h).toBeLessThan(2.2);
    expect(at.get("internet")!.y + at.get("internet")!.h).toBeLessThan(cloud.y);
    expect(at.get("mail")!.y).toBeGreaterThan(cloud.y + cloud.h);
  });

  it("keeps every box inside the cloud, and none over another", async () => {
    const at = rects(await layout(model));
    const cloud = at.get("box:cloud")!;
    const boxes = [...at].filter(([id]) => id.startsWith("box:app:")).map(([, r]) => r);
    expect(boxes).toHaveLength(6);
    for (const b of boxes) {
      expect(b.x).toBeGreaterThan(cloud.x);
      expect(b.x + b.w).toBeLessThan(cloud.x + cloud.w);
      expect(b.y).toBeGreaterThan(cloud.y);
      expect(b.y + b.h).toBeLessThan(cloud.y + cloud.h);
      for (const o of boxes) if (o !== b) expect(o.x + o.w <= b.x || b.x + b.w <= o.x || o.y + o.h <= b.y || b.y + b.h <= o.y).toBe(true);
    }
  });

  it("draws every line, from the bottom of one component to the top of the other, across or down only", async () => {
    const l = await layout(model);
    const at = rects(l);
    expect([...l.routes.keys()].sort()).toEqual(model.lines.map((x) => x.id).sort());
    for (const line of model.lines) {
      const pts = l.routes.get(line.id)!;
      const [from, to] = [at.get(line.from)!, at.get(line.to)!];
      expect(Math.abs(pts[0].y - (from.y + from.h)), `${line.id} leaves`).toBeLessThan(2);
      expect(Math.abs(pts[pts.length - 1].y - to.y), `${line.id} arrives`).toBeLessThan(2);
      expect(pts.slice(1).every((b, i) => b.x === pts[i].x || b.y === pts[i].y), `${line.id} is straight`).toBe(true);
    }
  });

  it("takes a line between two apps around the others, never through one", async () => {
    const l = await layout(model);
    const at = rects(l);
    const appOf = (id: string) => account.byId.get(id)!.app?.value;
    for (const line of model.lines) {
      const mine = new Set([appOf(line.from), appOf(line.to)]);
      const pts = l.routes.get(line.id)!;
      for (const x of apps.filter((a) => !mine.has(a))) {
        const through = pts.slice(1).some((b, i) => crosses(pts[i], b, at.get(`box:app:${x}`)!));
        expect(through, `${line.id} through ${x}`).toBe(false);
      }
    }
  });

  it("takes a line back up to the first row over it, with no internet above", async () => {
    const back = buildIndex({ taken_at: "", nodes: [...account.byId.values()].filter((n) => n.id !== "internet"), edges: [...apps.flatMap((x) => [edge(`${x}1`, `${x}2`), edge(`${x}2`, `${x}3`)]), edge("f3", "a1")] });
    const l = await layout(canvasModel(back, { env: null, flows: [] }));
    const at = rects(l);
    const pts = l.routes.get("f3>a1")!;
    expect(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    expect(Math.min(...pts.map((p) => p.y))).toBeGreaterThan(at.get("box:cloud")!.y);
    expect(Math.min(...pts.map((p) => p.y))).toBeLessThan(at.get("box:app:a")!.y);
  });

  it("never draws two lines on top of each other", async () => {
    const l = await layout(model);
    const pieces = [...l.routes].flatMap(([id, pts]) => pts.slice(1).map((b, i) => ({ id, a: pts[i], b })));
    const over = pieces.flatMap((p, i) =>
      pieces.slice(i + 1).flatMap((q) => {
        if (p.id === q.id) return [];
        const flat = (s: typeof p) => s.a.y === s.b.y;
        if (flat(p) !== flat(q)) return [];
        const [c, k] = flat(p) ? (["y", "x"] as const) : (["x", "y"] as const);
        const shared = Math.min(Math.max(p.a[k], p.b[k]), Math.max(q.a[k], q.b[k])) - Math.max(Math.min(p.a[k], p.b[k]), Math.min(q.a[k], q.b[k]));
        return Math.abs(p.a[c] - q.a[c]) < 4 && shared > 1 ? [`${p.id} on ${q.id}`] : [];
      }),
    );
    expect(over, JSON.stringify(Object.fromEntries(over.flatMap((o) => o.split(" on ")).map((id) => [id, l.routes.get(id)!.map((p) => [p.x, p.y])])))).toEqual([]);
  });
});
