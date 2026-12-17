import { describe, expect, it } from "vitest";
import { EXAMPLE_DESIGN, isExample } from "./exampleDesign";

describe("the example design", () => {
  it("is read from examples/demo-design, and knows itself", () => {
    expect(EXAMPLE_DESIGN.components.length).toBeGreaterThan(0);
    expect(isExample(EXAMPLE_DESIGN)).toBe(true);
    expect(isExample({ ...EXAMPLE_DESIGN, name: "other" })).toBe(false);
  });
});
