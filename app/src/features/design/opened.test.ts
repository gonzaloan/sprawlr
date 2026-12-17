import { describe, expect, it } from "vitest";
import { EXAMPLE_DESIGN } from "../../demo/exampleDesign";
import { openedDesign } from "./opened";

describe("opening a design file", () => {
  it("reads a design.json back", () => {
    expect(openedDesign(JSON.stringify(EXAMPLE_DESIGN), "design.json")).toEqual(
      { design: EXAMPLE_DESIGN },
    );
  });

  it("says what is wrong with a file that isn't a design, and what to open instead", () => {
    const opened = openedDesign('{"hello": 1}', "notes.json");
    expect(opened).toEqual({
      problem:
        "notes.json is not a sprawlr design. Open a design.json that sprawlr wrote.",
    });
    expect(openedDesign("not json", "x.json")).toHaveProperty("problem");
  });
});
