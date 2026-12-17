import { parseDesign, type Design } from "../../domain";

/** A design file opened from disk: the drawing it holds, or what is wrong with it. */
export function openedDesign(
  text: string,
  fileName: string,
): { design: Design } | { problem: string } {
  const design = parseDesign(text);
  return design
    ? { design }
    : {
        problem: `${fileName} is not a sprawlr design. Open a design.json that sprawlr wrote.`,
      };
}
