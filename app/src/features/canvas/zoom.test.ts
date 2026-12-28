import { describe, expect, it } from "vitest";
import { zoomAbout } from "./zoom";

describe("a click on a zoom button", () => {
  it("keeps what is in the middle of the part in view where it is", () => {
    const v = zoomAbout({ x: 40, y: 20, zoom: 0.5 }, 1.2, { x: 300, y: 400 }, 0.12, 2);
    expect(v.zoom).toBeCloseTo(0.6);
    // The point of the diagram under (300, 400) before is under it after.
    expect(((300 - 40) / 0.5) * v.zoom + v.x).toBeCloseTo(300);
    expect(((400 - 20) / 0.5) * v.zoom + v.y).toBeCloseTo(400);
  });

  it("stops at the closest and the furthest", () => {
    expect(zoomAbout({ x: 0, y: 0, zoom: 1.9 }, 1.2, { x: 0, y: 0 }, 0.12, 2).zoom).toBe(2);
    expect(zoomAbout({ x: 0, y: 0, zoom: 0.13 }, 1 / 1.2, { x: 0, y: 0 }, 0.12, 2).zoom).toBe(0.12);
  });
});
