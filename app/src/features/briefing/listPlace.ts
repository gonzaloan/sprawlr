// Where What needs attention was left when something in it was opened, so coming back lands there.
// Opening the list afresh (from the rail or a link) forgets it: it starts at the top.
import type { Index } from "../../domain";

export interface ListPlace {
  top: number;
  /** The item opened, focused again on coming back. */
  key: string;
}

let left: { ix: Index; scope: string; place: ListPlace } | null = null;

export const leaveList = (ix: Index, scope: string, place: ListPlace) => {
  left = { ix, scope, place };
};

/** Where the list of this scan and scope was left, if it was. */
export const listLeftAt = (ix: Index, scope: string): ListPlace | null => (left && left.ix === ix && left.scope === scope ? left.place : null);

export const forgetListPlace = () => {
  left = null;
};
