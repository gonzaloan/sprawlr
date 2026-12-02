import { describe, expect, it } from "vitest";
import { detour } from "./route";

const p = (x: number, y: number) => ({ x, y });

describe("how a route is drawn", () => {
  it("stays orthogonal while it reads as a line going down", () => {
    expect(detour([p(0, 0), p(0, 40), p(80, 40), p(80, 120)])).toBe(false);
  });

  it("is a curve when it winds through more than six bends", () => {
    const winding = [p(0, 0), ...Array.from({ length: 7 }, (_, i) => p(i % 2 ? 40 : 0, 20 * (i + 1))), p(0, 200)];
    expect(detour(winding)).toBe(true);
  });

  it("is a curve when it has to climb back up: as a dashed rectangle it would read as a group", () => {
    expect(detour([p(0, 200), p(0, 220), p(-60, 220), p(-60, 20), p(40, 20), p(40, 40)])).toBe(true);
  });
});
