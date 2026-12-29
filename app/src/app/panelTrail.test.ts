import { describe, expect, it } from "vitest";
import { onPanel, type LeftPanel } from "./panelTrail";

const left = (key: string, top = 0): LeftPanel => ({ key, top, open: [], control: null });

describe("the panels left on the way", () => {
  it("comes back to a panel as it was left, and forgets the ones after it", () => {
    const one = onPanel([], left("steps", 300), "details:a", false);
    expect(one).toEqual({ trail: [left("steps", 300)], back: null });
    const two = onPanel(one.trail, left("details:a", 40), "details:b", false);
    expect(two.trail.map((l) => l.key)).toEqual(["steps", "details:a"]);
    expect(onPanel(two.trail, left("details:b"), "details:a", true)).toEqual({ trail: [left("steps", 300)], back: left("details:a", 40) });
    expect(onPanel(two.trail, left("details:b"), "steps", true)).toEqual({ trail: [], back: left("steps", 300) });
  });

  it("opens a panel afresh when it is opened again, not gone back to", () => {
    const again = onPanel([left("steps", 300)], left("details:a", 40), "steps", false);
    expect(again).toEqual({ trail: [left("details:a", 40)], back: null });
  });

  it("starts over once no panel is open", () => {
    expect(onPanel([left("steps", 300)], left("details:a"), null, true)).toEqual({ trail: [], back: null });
    expect(onPanel([], null, "steps", false)).toEqual({ trail: [], back: null });
  });
});
