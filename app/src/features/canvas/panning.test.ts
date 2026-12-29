import { describe, expect, it } from "vitest";
import { panLimits, type Seen } from "./panning";

const SPAN: [[number, number], [number, number]] = [[0, 0], [1000, 800]];
const seen = (s: Partial<Seen> = {}): Seen => ({ width: 1000, height: 800, coveredRight: 0, coveredBottom: 0, zoom: 1, ...s });

describe("how far the diagram can be moved", () => {
  it("always leaves a component's worth of it in sight, on every side", () => {
    // With its left edge 180 px from the right of the canvas, or its right edge 180 px from the left.
    expect(panLimits(SPAN, seen())).toEqual([[-820, -620], [1820, 1420]]);
  });

  it("counts it on screen: further out there is more room around it", () => {
    expect(panLimits(SPAN, seen({ zoom: 0.5 }))).toEqual([[-1640, -1240], [2640, 2040]]);
  });

  it("keeps it in sight beside the panel, not under it", () => {
    const [[left]] = panLimits(SPAN, seen({ coveredRight: 400 }));
    expect(left).toBe(-420);
  });

  it("keeps half of a canvas smaller than that", () => {
    expect(panLimits(SPAN, seen({ width: 200, height: 200 }))[0]).toEqual([-100, -100]);
  });
});
