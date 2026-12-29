import { describe, expect, it } from "vitest";
import demo from "../../demo/demo-snapshot.json";
import { buildIndex, canvasModel, insightsOf, type ArchNode, type Snapshot } from "../../domain";
import { laidOut, layout } from "./layout";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const flows = insightsOf(snap).flows;

describe("the diagram's layout", () => {
  const node = (id: string): ArchNode => ({ id, kind: { type: "lambda_function" }, name: id, account: "1", region: "us-east-1", parent: null, aliases: [], app: null, env: null, tags: {}, attrs: null, health: "unknown" });

  it("puts every tile in the same place for the same snapshot", async () => {
    const at = async () => (await layout(canvasModel(ix, { env: "prod", flows }))).placed.map((p) => [p.item.id, p.x, p.y, p.w, p.h]);
    expect(await at()).toEqual(await at());
  });

  it("is kept with its diagram, so coming back to it draws it at once", async () => {
    const m = canvasModel(ix, { env: "prod", flows });
    expect(laidOut(m)).toBeNull();
    const l = await layout(m);
    expect(laidOut(m)).toBe(l);
    expect(await layout(m)).toBe(l);
    // Laid out another way, it is another layout.
    expect(laidOut(m, { labelled: true })).toBeNull();
  });

  it("reads top to bottom: the internet above the AWS Cloud, public subnets above private ones", async () => {
    const l = await layout(canvasModel(ix, { env: "prod", flows }));
    const y = (match: (id: string) => boolean) => l.placed.find((p) => match(p.item.id))!.y;
    expect(y((id) => id.includes("internet") || id === "internet")).toBeLessThan(y((id) => id === "box:cloud"));
    const vpcTier = (kind: string) => (id: string) => id.startsWith("box:tier:") && id.endsWith(`:${kind}`);
    expect(y(vpcTier("public"))).toBeLessThan(y(vpcTier("private")));
  });

  it("routes every line", async () => {
    const m = canvasModel(ix, { env: "prod", flows });
    const l = await layout(m);
    expect(m.lines.every((line) => (l.routes.get(line.id)?.length ?? 0) >= 2)).toBe(true);
  });

  it("stacks components no line joins in rows of three when asked, instead of one long row", async () => {
    const loose = buildIndex({ taken_at: "", nodes: ["a", "b", "c", "d", "e"].map(node), edges: [] });
    const m = canvasModel(loose, { env: null, flows: [], whole: true });
    const tiles = (await layout(m, { looseRows: 3 })).placed.filter((p) => p.item.kind === "tile");
    expect(new Set(tiles.map((p) => Math.round(p.y / 10))).size).toBe(2);
    expect(new Set(tiles.map((p) => p.x)).size).toBeLessThanOrEqual(3);
  });

  it("draws every line with straight pieces only, across or down, never a diagonal kink", async () => {
    const l = await layout(canvasModel(ix, { env: "prod", flows }));
    // Even half a pixel off reads as a kink: a rounded corner turns toward the side it leans.
    const kinked = [...l.routes].filter(([, pts]) => pts.slice(1).some((b, i) => b.x !== pts[i].x && b.y !== pts[i].y));
    expect(kinked.map(([id, pts]) => `${id} ${JSON.stringify(pts.map((p) => [Math.round(p.x), Math.round(p.y)]))}`)).toEqual([]);
  });

  it("never wraps a line around: one that has to climb back up leaves the top of its component and arrives at the bottom of the other", async () => {
    const l = await layout(canvasModel(ix, { env: "prod", flows }));
    const wraps = [...l.routes].filter(([, pts]) => {
      const ys = pts.map((p) => p.y);
      const down = ys.every((y, i) => i === 0 || y >= ys[i - 1] - 1);
      const up = ys.every((y, i) => i === 0 || y <= ys[i - 1] + 1);
      return !down && !up;
    });
    expect(wraps.map(([id, pts]) => `${id} ${JSON.stringify(pts.map((p) => [Math.round(p.x), Math.round(p.y)]))}`)).toEqual([]);
  });

  it("leaves rows inside a box as far apart as outside it, so a step's number fits between two stacked components", async () => {
    const m = canvasModel(ix, { env: "prod", flows });
    const l = await layout(m);
    const tileOf = (name: string) => l.placed.find((p) => p.item.kind === "tile" && ix.byId.get(p.item.id)?.name.includes(name))!;
    const [from, to] = [tileOf("InvoiceProcessor"), tileOf("InvoicesTable")];
    expect(from.parent).toBe(to.parent);
    expect(from.parent).toBeDefined();
    expect(to.y - (from.y + from.h)).toBeGreaterThanOrEqual(48);
  });

  it("leaves room between rows for a label and the arrow under it when every line is labelled", async () => {
    const edge = (from: string, to: string) => ({ from, to, kind: "invokes" as const, evidence: [{ kind: "declared" as const, source: "x", detail: null, seen_at: "" }] });
    const chain = buildIndex({ taken_at: "", nodes: ["a", "b"].map(node), edges: [edge("a", "b")] });
    const m = canvasModel(chain, { env: null, flows: [], whole: true });
    const gap = async (labelled: boolean) => {
      const [a, b] = (await layout(m, { labelled })).placed.filter((p) => p.item.kind === "tile").sort((p, q) => p.y - q.y);
      return b.y - (a.y + a.h);
    };
    expect(await gap(true)).toBeGreaterThanOrEqual(60);
    expect(await gap(false)).toBeLessThan(60);
  });
});
