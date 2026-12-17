import { describe, expect, it } from "vitest";
import { chipCorners, chipsOn, marksOn } from "./placement";
import type { Layout } from "./layout";
import type { ArchNode } from "../../domain";
import type { Rect } from "./route";

describe("where a tile's chips hang", () => {
  const tile = { x: 100, y: 100, w: 180, h: 52 };
  const zones = { w: 60, h: 16 };
  const change = { w: 62, h: 14 };
  const at = (h?: { at: { edge: string; side: string; offset: number } }) => (h ? `${h.at.edge}-${h.at.side}+${h.at.offset}` : "none");
  const down = (x: number) => [{ x, y: 152 }, { x, y: 300 }];
  const into = (x: number) => [{ x, y: 0 }, { x, y: 100 }];
  const clear = (r: Rect, lines: { x: number; y: number }[][]) =>
    lines.every((pts) => pts.every((p) => !(p.x >= r.x - 4 && p.x <= r.x + r.w + 4)) || pts.every((p) => p.y < r.y - 4) || pts.every((p) => p.y > r.y + r.h + 4));

  it("hangs the zones chip over the top-left corner and the change chip under the bottom-right when no line is there", () => {
    const c = chipCorners(tile, { zones, change }, []);
    expect(c.zones).toEqual({ at: { edge: "top", side: "left", offset: 10 }, rect: { x: 110, y: 86, w: 60, h: 16 } });
    expect(c.change).toEqual({ at: { edge: "bottom", side: "right", offset: 10 }, rect: { x: 208, y: 150, w: 62, h: 14 } });
  });

  it("moves a chip to the first corner no line reaches, so no arrowhead lands on it", () => {
    const c = chipCorners(tile, { zones, change }, [into(150), down(250)]);
    expect([at(c.zones), at(c.change)]).toEqual(["top-right+10", "bottom-left+10"]);
    // Never on the other chip, nor on the tile's dot.
    expect(at(chipCorners(tile, { zones, change }, [down(250), down(130)]).change)).toBe("top-right+10");
    const dot = { x: 262, y: 92, w: 18, h: 18 };
    expect(at(chipCorners(tile, { zones, change }, [down(250), down(130)], [dot]).change)).not.toMatch(/^top-right/);
  });

  it("slides along its edge between the lines when one reaches every corner, still over the tile", () => {
    const lines = [into(120), into(260), down(120), down(260)];
    const c = chipCorners(tile, { zones, change }, lines);
    for (const [h, edge] of [[c.zones!, "top"], [c.change!, "bottom"]] as const) {
      expect(h.at.edge).toBe(edge);
      expect(clear(h.rect, lines)).toBe(true);
      expect(h.rect.x >= tile.x && h.rect.x + h.rect.w <= tile.x + tile.w).toBe(true);
    }
  });

  it("hangs out past the tile only when nothing over it is clear, held by its inner side, and off the tiles around", () => {
    const lines = [140, 200, 240].flatMap((x) => [into(x), down(x)]);
    const out = chipCorners(tile, { zones }, lines).zones!;
    expect(clear(out.rect, lines)).toBe(true);
    expect(out.rect.x).toBeLessThan(tile.x);
    // Out to the left, it is held by its right side: a wider estimate than drawn grows away from the tile.
    expect(out.at.side).toBe("right");
    expect(out.rect.x + out.rect.w - tile.x).toBeGreaterThanOrEqual(24);
    const neighbour = { x: 20, y: 100, w: 70, h: 52 };
    const right = chipCorners(tile, { zones }, lines, [neighbour]).zones!;
    expect(right.rect.x + right.rect.w).toBeGreaterThan(tile.x + tile.w);
    expect(right.at.side).toBe("left");
  });

  it("keeps its first corner when no place on either edge is clear", () => {
    const dense = Array.from({ length: 10 }, (_, i) => 100 + i * 20).flatMap((x) => [into(x), down(x)]);
    const c = chipCorners(tile, { zones, change }, dense);
    expect([at(c.zones), at(c.change)]).toEqual(["top-left+10", "bottom-right+10"]);
  });
});

describe("chips and step numbers on a laid-out diagram", () => {
  const node = (name: string) => ({ id: name, name, kind: { type: "rds_cluster" }, tags: {} }) as unknown as ArchNode;
  // A database in a region, read by a line that lands on its top-left corner.
  const laid: Layout = {
    placed: [
      { item: { kind: "box", id: "region", box: "region", label: "Region us-east-1", children: [] }, depth: 0, x: 0, y: 0, w: 600, h: 400 },
      { item: { kind: "tile", id: "db", node: node("db"), zones: "Multi-AZ" }, parent: "region", depth: 1, x: 40, y: 60, w: 180, h: 52 },
    ],
    routes: new Map([["api>db", [{ x: 80, y: 0 }, { x: 80, y: 60 }]]]),
  };

  it("hangs a chip off the corner a line lands on, in the box's coordinates added up", () => {
    const hung = chipsOn(laid, 1, new Map()).get("db")!.zones!;
    expect(hung.at.edge).toBe("top");
    expect(hung.at.side).toBe("right");
    expect(hung.rect.x).toBeGreaterThan(80 + 4);
  });

  it("keeps a step number off the chip it hangs", () => {
    const chips = chipsOn(laid, 1, new Map());
    const at = marksOn(laid, [{ l: { id: "api>db", verbs: ["reads"] }, on: true, label: false, badges: [1] }], 1, new Map(), chips).get("api>db")!;
    const chip = chips.get("db")!.zones!.rect;
    const badge = { x: at.x - 12.5, y: at.y - 11, w: 25, h: 22 };
    const apart = badge.x + badge.w <= chip.x || chip.x + chip.w <= badge.x || badge.y + badge.h <= chip.y || chip.y + chip.h <= badge.y;
    expect(apart).toBe(true);
  });
});
