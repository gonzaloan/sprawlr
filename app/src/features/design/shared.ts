// What the design panel's parts share.
import { DESIGN_KINDS, type Design, type DesignKind } from "../../domain";
import type { Loss } from "./history";

/**
 * A change to the drawing. Every change can be undone; `loss` marks one that loses work, to offer
 * the way back at once. Changes with the same `merge` key in a row (a name typed) are one step.
 */
export type Change = (d: Design, loss?: Loss, merge?: string) => void;

/** AWS names are typed as they are: no capital letter, correction or spell check added on the way (macOS adds them). */
export const AWS_NAME = {
  autoCapitalize: "off",
  autoCorrect: "off",
  spellCheck: false,
} as const;
export const label = (k: DesignKind) =>
  DESIGN_KINDS.find((x) => x.kind === k)!.label;
export const nameIn = (d: Design, id: string) =>
  d.components.find((c) => c.id === id)?.name ?? id;
export const kindIn = (d: Design, id: string) =>
  d.components.find((c) => c.id === id)!.kind;
