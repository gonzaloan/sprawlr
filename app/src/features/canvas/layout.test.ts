import { describe, expect, it } from "vitest";
import demo from "../../demo/demo-snapshot.json";
import { buildIndex, canvasModel, insightsOf, type Snapshot } from "../../domain";
import { layout } from "./layout";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const flows = insightsOf(snap).flows;

describe("the diagram's layout", () => {
  it("puts every tile in the same place for the same snapshot", async () => {
    const at = async () => (await layout(canvasModel(ix, { env: "prod", flows }))).placed.map((p) => [p.item.id, p.x, p.y, p.w, p.h]);
    expect(await at()).toEqual(await at());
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
});
