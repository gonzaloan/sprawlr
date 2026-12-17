import { describe, expect, it } from "vitest";
import { readView, viewFor } from "./Framer";

const room = { width: 1000, height: 800, top: 48, left: 32, right: 32, bottom: 80 };

describe("the view a framing asks for", () => {
  it("shows the whole box, centred in the room the panel and the legend leave", () => {
    const v = viewFor({ x: 100, y: 100, w: 1404, h: 450 }, room);
    expect(v.zoom).toBeCloseTo(0.6667, 3);
    // Centred: as much room left over above as below.
    const [top, bottom] = [100 * v.zoom + v.y, 800 - 80 - (550 * v.zoom + v.y)];
    expect(top - 48).toBeCloseTo(bottom, 5);
  });

  it("never frames closer than what reads well, however small the box", () => {
    expect(viewFor({ x: 0, y: 0, w: 10, h: 10 }, room).zoom).toBe(0.85);
  });

  it("keeps a zoom asked for, centring the box at it", () => {
    const v = viewFor({ x: 0, y: 0, w: 2000, h: 50 }, room, 0.8);
    expect(v.zoom).toBe(0.8);
    expect(v.x).toBeCloseTo(32 + (936 - 1600) / 2, 5);
  });

  it("starts from the top, where a flow enters, when what it frames is too tall to read whole", () => {
    const v = viewFor({ x: 0, y: 100, w: 400, h: 3000 }, room, undefined, 0.6);
    expect(v.zoom).toBe(0.6);
    expect(100 * v.zoom + v.y).toBeCloseTo(48, 5);
  });

  it("shows the boxes what it frames sits in whole, when they fit at the same zoom (a small environment)", () => {
    const around = { x: -200, y: 0, w: 900, h: 500 };
    const v = viewFor({ x: 300, y: 100, w: 300, h: 200 }, room, undefined, undefined, around);
    expect(v.zoom).toBe(0.85);
    expect(around.x * v.zoom + v.x).toBeGreaterThanOrEqual(32 - 1e-6);
    expect((around.x + around.w) * v.zoom + v.x).toBeLessThanOrEqual(1000 - 32 + 1e-6);
    expect(around.y * v.zoom + v.y).toBeGreaterThanOrEqual(48 - 1e-6);
  });

  it("goes a little further out to show the boxes it sits in whole, rather than cut one at the panel", () => {
    const around = { x: -200, y: 0, w: 1200, h: 500 };
    const v = viewFor({ x: 300, y: 100, w: 300, h: 200 }, room, undefined, 0.5, around);
    expect(v.zoom).toBeCloseTo(936 / 1200, 5);
    expect(around.x * v.zoom + v.x).toBeCloseTo(32, 5);
  });

  it("still shows a line that bulges out of the boxes around what it frames", () => {
    const box = { x: -260, y: 100, w: 560, h: 200 };
    const v = viewFor(box, room, undefined, 0.5, { x: -200, y: 0, w: 1100, h: 500 });
    expect(box.x * v.zoom + v.x).toBeGreaterThanOrEqual(32 - 1e-6);
  });

  it("keeps to what it frames when the boxes around it would take it much further out", () => {
    const box = { x: 300, y: 100, w: 300, h: 200 };
    expect(viewFor(box, room, undefined, undefined, { x: -2000, y: 0, w: 5000, h: 500 })).toEqual(viewFor(box, room));
  });

  it("fits a wide flow by its width rather than cut its sides, down to a floor", () => {
    // 2000 wide in 936 of room: at 0.6 it would lose both ends; it fits its width instead.
    const v = viewFor({ x: 0, y: 0, w: 2000, h: 3000 }, room, undefined, 0.6);
    expect(v.zoom).toBeCloseTo(0.468, 3);
    expect(v.y).toBeCloseTo(48, 5);
    expect(viewFor({ x: 0, y: 0, w: 4000, h: 300 }, room, undefined, 0.6).zoom).toBe(0.45);
  });
});

describe("opening a component from far out", () => {
  const one = { x: 400, y: 300, w: 176, h: 50 };
  const far = { x: 0, y: 0, zoom: 0.5 };
  const onScreen = (v: { x: number; y: number; zoom: number }) => [(400 + 88) * v.zoom + v.x, (300 + 25) * v.zoom + v.y];

  it("comes close enough to read it and its neighbours, where it already is on screen", () => {
    const v = readView({ x: 300, y: 200, w: 600, h: 300 }, one, room, far);
    expect(v.zoom).toBe(0.85);
    expect(onScreen(v)[0]).toBeCloseTo(onScreen(far)[0], 5);
    expect(onScreen(v)[1]).toBeCloseTo(onScreen(far)[1], 5);
  });

  it("goes a little further out to keep every neighbour beside it, none under the panel", () => {
    const around = { x: 0, y: 200, w: 1300, h: 300 };
    const v = readView(around, one, room, far);
    expect(v.zoom).toBeCloseTo(936 / 1300, 5);
    expect(around.x * v.zoom + v.x).toBeGreaterThanOrEqual(32 - 1e-6);
    expect((around.x + around.w) * v.zoom + v.x).toBeLessThanOrEqual(1000 - 32 + 1e-6);
  });

  it("reads the component alone when its neighbours don't fit at that zoom", () => {
    const v = readView({ x: 0, y: 0, w: 3000, h: 300 }, one, room, far);
    expect(v.zoom).toBe(0.8);
    expect(onScreen(v)[0]).toBeCloseTo(onScreen(far)[0], 5);
  });

  it("slides only as much as keeps it in the room the panel leaves", () => {
    // Under the panel on the right: it comes left just far enough.
    const v = readView(one, one, room, { x: 700, y: 0, zoom: 0.5 });
    expect((400 + 176) * v.zoom + v.x).toBeCloseTo(1000 - 32, 5);
  });

  it("comes as close as it would from far out when the view on screen was of another layout, whatever its zoom", () => {
    expect(readView({ x: 300, y: 200, w: 600, h: 300 }, one, room, { x: 0, y: 0, zoom: 1.6 }, true).zoom).toBe(0.85);
  });

  it("centres it in the room when the view on screen was of another layout (Find switched the environment)", () => {
    const v = readView(one, one, room, { x: 0, y: -400, zoom: 0.5 }, true);
    const [x, y] = onScreen(v);
    expect(x).toBeCloseTo(32 + 936 / 2, 5);
    expect(y).toBeCloseTo(48 + 672 / 2, 5);
  });

  it("never zooms out when it is already close enough to read", () => {
    expect(readView({ x: 0, y: 0, w: 3000, h: 300 }, one, room, { x: 0, y: 0, zoom: 0.95 }).zoom).toBe(0.95);
  });
});
