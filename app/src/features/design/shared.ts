// What the design panel's parts share.
import { DESIGN_KINDS, type Design, type DesignKind } from "../../domain";

/** A change to the drawing; `undoable` names one that loses work, so it can be undone. */
export type Change = (d: Design, undoable?: string) => void;

/** AWS names are typed as they are: no capital letter, correction or spell check added on the way (macOS adds them). */
export const AWS_NAME = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const;
export const label = (k: DesignKind) => DESIGN_KINDS.find((x) => x.kind === k)!.label;
export const nameIn = (d: Design, id: string) => d.components.find((c) => c.id === id)?.name ?? id;
