// The example design (examples/demo-design, where its code is kept as `sprawlr design` writes it).
import { parseDesign, type Design } from "../domain";
import design from "../../../examples/demo-design/design.json";

const parsed = parseDesign(JSON.stringify(design));
if (!parsed) throw new Error("examples/demo-design/design.json is not a design");
export const EXAMPLE_DESIGN: Design = parsed;

/** Whether the drawing is the example's. */
export const isExample = (d: Design) => JSON.stringify(d) === JSON.stringify(EXAMPLE_DESIGN);
