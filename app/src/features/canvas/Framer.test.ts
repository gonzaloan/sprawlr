import { describe, expect, it } from "vitest";
import { besideList, clearOf, farthestFor, framedAgain, framedOf, moveFor, readView, slideIn, stepIn, viewFor, type Framing } from "./Framer";

const room = { width: 1000, height: 800, top: 48, left: 32, right: 32, bottom: 80 };

describe("what is framed again when the window changes size", () => {
  const app: Framing = { ids: ["a", "b"], key: 1, inSight: "a" };
  const opened: Framing = { ids: ["b", "c"], key: 2, remember: true, focus: "b" };

  it("is the component read up close, or the place under one that opened without moving the diagram", () => {
    expect(framedAgain(opened, app, true)).toMatchObject({ ids: ["b", "c"], focus: "b" });
    expect(framedAgain(opened, app, false)).toMatchObject({ ids: ["a", "b"], inSight: "b" });
  });

  it("is the place once the component is closed, or gone back to, never the one shown before it", () => {
    expect(framedAgain({ ids: null, key: 3, back: true }, app, false)).toMatchObject({ ids: ["a", "b"] });
    const returned = framedAgain({ ...app, key: 4, restore: "view" }, { ...app, key: 4, restore: "view" }, false);
    expect(returned?.ids).toEqual(["a", "b"]);
    // The view kept was for the window as it was.
    expect(returned?.restore).toBeUndefined();
  });

  it("is what Find opened in another environment when no place was framed there, and nothing when there is nothing to go by", () => {
    expect(framedAgain(opened, null, false)).toMatchObject({ ids: ["b", "c"] });
    expect(framedAgain({ ids: null, key: 3, back: true }, null, false)).toBeNull();
  });
});

describe("the view a framing asks for", () => {
  it("shows the whole box, centred in the room the panel and the legend leave", () => {
    const v = viewFor({ x: 100, y: 100, w: 1404, h: 450 }, room);
    expect(v.zoom).toBeCloseTo(0.6667, 3);
    // Centred: as much room left over above as below.
    const [top, bottom] = [100 * v.zoom + v.y, 800 - 80 - (550 * v.zoom + v.y)];
    expect(top - 48).toBeCloseTo(bottom, 5);
  });

  it("goes down to the edge of the canvas when nothing framed ends up under the legend's corner", () => {
    const legend = { x: 12, y: 756, w: 80, h: 32 };
    const view = { x: 0, y: 0, zoom: 0.5 };
    expect(clearOf(legend, [{ x: 400, y: 1500, w: 150, h: 60 }], view)).toBe(true);
    expect(clearOf(legend, [{ x: 400, y: 1500, w: 150, h: 60 }, { x: 40, y: 1500, w: 150, h: 60 }], view)).toBe(false);
    // Close to it is as good as under it, and a line passing there counts.
    expect(clearOf(legend, [{ x: 190, y: 1500, w: 150, h: 60 }], view)).toBe(false);
    expect(clearOf(legend, [{ x: 60, y: 900, w: 0, h: 900 }], view)).toBe(false);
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

describe("a place too big to read whole", () => {
  const app = { x: 2000, y: 1500, w: 800, h: 600 };
  const withInternet = { x: 1000, y: 0, w: 1800, h: 2100 };

  it("is framed without what stands apart from it: the internet, far above a big account's apps", () => {
    expect(framedOf(withInternet, app, room, 0.4)).toBe(app);
  });

  it("keeps the internet when names read with it in view", () => {
    expect(framedOf({ x: 1000, y: 0, w: 1200, h: 900 }, app, room, 0.4)).toEqual({ x: 1000, y: 0, w: 1200, h: 900 });
    expect(framedOf(withInternet, undefined, room, 0.4)).toBe(withInternet);
  });

  it("is shown whole, as a map of its apps, when it has them, and from its top when it doesn't", () => {
    const account = { x: 0, y: 0, w: 3600, h: 2400 };
    expect(farthestFor(account, room, { least: 0.6, map: 0.2 })).toBe(0.2);
    expect(farthestFor(account, room, { least: 0.6 })).toBe(0.6);
    expect(farthestFor({ x: 0, y: 0, w: 1300, h: 900 }, room, { least: 0.6, map: 0.2 })).toBe(0.6);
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

  it("goes as far out as names read when its neighbours don't fit, and shares what is cut", () => {
    const around = { x: 0, y: 200, w: 1700, h: 1000 };
    const v = readView(around, one, room, { x: 0, y: -400, zoom: 0.5 });
    expect(v.zoom).toBe(0.6);
    // Too wide: as much is cut on the left as on the right. Not too tall: none of them is cut above or below.
    expect(32 - v.x).toBeCloseTo(1700 * 0.6 + v.x - (1000 - 32), 5);
    // Much too wide, the component itself is still in view.
    expect(one.x * 0.6 + readView({ ...around, w: 9000 }, one, room, far).x).toBeGreaterThanOrEqual(32 - 1e-6);
    expect(around.y * v.zoom + v.y).toBeGreaterThanOrEqual(48 - 1e-6);
    expect((around.y + around.h) * v.zoom + v.y).toBeLessThanOrEqual(800 - 80 + 1e-6);
  });

  it("slides only as much as keeps it in the room the panel leaves", () => {
    // Under the panel on the right: it comes left just far enough.
    const v = readView(one, one, room, { x: 700, y: 0, zoom: 0.5 });
    expect((400 + 176) * v.zoom + v.x).toBeCloseTo(1000 - 32, 5);
  });

  it("comes as close as it would from far out when the view on screen was of another layout, whatever its zoom", () => {
    expect(readView({ x: 300, y: 200, w: 600, h: 300 }, one, room, { x: 0, y: 0, zoom: 1.6 }, { centre: true }).zoom).toBe(0.85);
  });

  it("centres it in the room when the view on screen was of another layout (Find switched the environment)", () => {
    const v = readView(one, one, room, { x: 0, y: -400, zoom: 0.5 }, { centre: true });
    const [x, y] = onScreen(v);
    expect(x).toBeCloseTo(32 + 936 / 2, 5);
    expect(y).toBeCloseTo(48 + 672 / 2, 5);
  });

  it("from one component to the next, goes out only as far as shows what the next talks to, and never in", () => {
    const wide = { x: 0, y: 200, w: 1300, h: 300 };
    expect(readView(wide, one, room, { x: 0, y: 0, zoom: 0.85 }, { reading: true }).zoom).toBeCloseTo(936 / 1300, 5);
    expect(readView({ x: 300, y: 200, w: 600, h: 300 }, one, room, { x: 0, y: 0, zoom: 0.7 }, { reading: true }).zoom).toBe(0.7);
  });

  it("keeps the zoom the person chose, when names read at it", () => {
    expect(readView({ x: 0, y: 0, w: 3000, h: 300 }, one, room, { x: 0, y: 0, zoom: 0.95 }, { theirs: true }).zoom).toBe(0.95);
    expect(readView({ x: 300, y: 200, w: 600, h: 300 }, one, room, far, { theirs: true }).zoom).toBe(0.85);
  });
});

describe("the account beside a list", () => {
  const now = { x: 0, y: 0, zoom: 0.7 };

  it("keeps the zoom on screen when the whole width fits beside it", () => {
    expect(besideList({ x: 0, y: 0, w: 1200, h: 400 }, room, now, false).zoom).toBe(0.7);
  });

  it("goes further out rather than cut its sides, so what an item lights is in view", () => {
    const v = besideList({ x: 0, y: 0, w: 1560, h: 400 }, room, now, false);
    expect(v.zoom).toBeCloseTo(0.6, 5);
    expect(v.x).toBeCloseTo(32, 5);
  });

  it("never goes past where shapes stop reading, nor changes a zoom the person chose", () => {
    expect(besideList({ x: 0, y: 0, w: 9000, h: 400 }, room, now, false).zoom).toBe(0.45);
    expect(besideList({ x: 0, y: 0, w: 1560, h: 400 }, room, now, true).zoom).toBe(0.7);
  });

  it("never comes closer than the zoom on screen", () => {
    expect(besideList({ x: 0, y: 0, w: 1200, h: 400 }, room, { ...now, zoom: 0.4 }, false).zoom).toBe(0.4);
  });

  it("keeps a map of the account whole beside it, down to where its apps' names stop reading", () => {
    expect(besideList({ x: 0, y: 0, w: 3120, h: 400 }, room, { ...now, zoom: 0.4 }, false).zoom).toBeCloseTo(0.3, 5);
    expect(besideList({ x: 0, y: 0, w: 9000, h: 400 }, room, { ...now, zoom: 0.4 }, false).zoom).toBe(0.2);
  });
});

describe("bringing something into view at the zoom on screen", () => {
  const now = { x: 0, y: 0, zoom: 1 };

  it("moves nothing when it is already in view", () => {
    expect(slideIn({ x: 300, y: 200, w: 176, h: 54 }, room, now)).toEqual(now);
  });

  it("slides only as far as it takes, never zooming", () => {
    expect(slideIn({ x: 1100, y: 200, w: 176, h: 54 }, room, now)).toEqual({ x: 1000 - 32 - 1276, y: 0, zoom: 1 });
    expect(slideIn({ x: 300, y: -100, w: 176, h: 54 }, room, now)).toEqual({ x: 0, y: 148, zoom: 1 });
  });

  it("has no view to offer when it doesn't fit at that zoom", () => {
    expect(slideIn({ x: 0, y: 0, w: 1200, h: 54 }, room, now)).toBeNull();
    expect(slideIn({ x: 0, y: 0, w: 100, h: 900 }, room, now)).toBeNull();
  });
});

describe("what the camera does with a framing", () => {
  const now = { kept: false, hasBefore: false, moved: false, readable: false };
  const ask = (f: Partial<Framing>, at: Partial<typeof now> = {}) => moveFor({ ids: ["a"], key: 1, ...f }, { ...now, ...at });

  it("frames what was asked for", () => {
    expect(ask({})).toBe("frame");
    expect(ask({}, { moved: true })).toBe("frame");
  });

  it("goes back to the view kept, or frames the place when it means nothing on this layout", () => {
    expect(ask({ restore: "1" }, { kept: true, moved: true })).toBe("kept");
    expect(ask({ restore: "1" }, { moved: true })).toBe("frame");
  });

  it("frames the account when a list closes, unless the person moved the diagram meanwhile", () => {
    expect(ask({ unlessMoved: true })).toBe("frame");
    expect(ask({ unlessMoved: true }, { moved: true })).toBe("stay");
    expect(ask({ restore: "1", unlessMoved: true }, { kept: true, moved: true })).toBe("kept");
  });

  it("goes back to the view before a component was opened, unless the person moved the diagram since", () => {
    expect(ask({ back: true }, { hasBefore: true })).toBe("back");
    expect(ask({ back: true }, { hasBefore: true, moved: true })).toBe("stay");
    expect(ask({ back: true })).toBe("stay");
  });

  it("stays where it is when what is opened already reads and is in view", () => {
    expect(ask({ focus: "api" }, { readable: true })).toBe("stay");
    expect(ask({ focus: "api" })).toBe("frame");
    // Find shows where what it found is, even when it was in sight.
    expect(ask({ focus: "api", always: true }, { readable: true })).toBe("frame");
  });

  it("keeps the person's zoom when a drawing changes, once they have moved it", () => {
    expect(ask({ ids: null, changed: ["c3"] })).toBe("frame");
    expect(ask({ ids: null, changed: ["c3"] }, { moved: true })).toBe("slide");
  });
});

describe("a step lit while it is out of view", () => {
  const room = { width: 1000, height: 600, top: 48, left: 32, right: 32, bottom: 64 };
  const now = { x: 0, y: 0, zoom: 1 };
  const from = { x: 300, y: 300, w: 176, h: 54 };

  it("slides in with where it comes from, or alone when both don't fit", () => {
    expect(stepIn(from, { ...from, y: 560 }, room, now)).toEqual({ x: 0, y: 600 - 64 - 614, zoom: 1 });
    expect(stepIn(from, { ...from, y: 1200 }, room, now)).toEqual({ x: 0, y: 600 - 64 - 1254, zoom: 1 });
  });

  it("moves nothing when where it goes is in view", () => {
    expect(stepIn(from, { ...from, x: 500, y: 400 }, room, now)).toBeNull();
    expect(stepIn({ ...from, y: -400 }, { ...from, y: 400 }, room, now)).toBeNull();
  });
});
