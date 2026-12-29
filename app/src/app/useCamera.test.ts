import { describe, expect, it } from "vitest";
import type { ArchNode, CanvasBox, CanvasModel, CanvasTile } from "../domain";
import { limitsFor } from "./useCamera";

const tile = (id: string, type = "lambda_function"): CanvasTile => ({
  kind: "tile",
  id,
  node: { id, kind: { type }, name: id, account: null, region: null, parent: null, aliases: [], app: null, env: null, tags: {}, attrs: null, health: "unknown" } satisfies ArchNode,
});
const box = (id: string, kind: CanvasBox["box"], children: CanvasBox["children"]): CanvasBox => ({ kind: "box", id, box: kind, label: id, children });
const drawn = (...inCloud: CanvasBox[]): CanvasModel => ({ env: null, roots: [tile("internet", "internet"), box("box:cloud", "cloud", inCloud)], lines: [], drawnAs: new Map(), names: new Map() });

const network = drawn(box("region", "region", [tile("api")]));
const byApp = drawn(box("orders", "app", [tile("api")]), box("billing", "app", [tile("pay")]));

describe("how far out a place opens", () => {
  it("opens the account close enough to read names", () => {
    expect(limitsFor(network, { kind: "overview" }, null)).toEqual({ least: 0.6 });
  });

  it("opens an account of many apps whole when it is too big for that, as a map of them", () => {
    expect(limitsFor(byApp, { kind: "overview" }, null)).toEqual({ least: 0.6, map: 0.2 });
  });

  it("never opens a flow or an app too far out to read, leaving the internet out when it takes that", () => {
    expect(limitsFor(byApp, { kind: "flow", id: "f" }, ["internet", "api"])).toEqual({ least: 0.4, core: ["api"] });
    expect(limitsFor(byApp, { kind: "app", name: "orders" }, ["internet", "api"])).toEqual({ least: 0.4, core: ["api"] });
  });
});
