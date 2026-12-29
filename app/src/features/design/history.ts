// The steps back (and forward again) through changes to a drawing.
import type { StartNote } from "../../domain";

export const HISTORY_CAP = 50;

/** A change that loses work: what it is called, and what kind it is (the UI never reads the words). */
export interface Loss {
  said: string;
  /** A component or connection removed; the whole drawing replaced (cleared, opened); or redrawn from an app. */
  kind: "remove" | "replace" | "start";
  /** For a start: the app redrawn and what was said of it, so a redo can say it again. */
  started?: { app: string } & StartNote;
}

interface Step<T> {
  state: T;
  /** The change away from (or back to) this state, if it lost work. */
  loss: Loss | null;
}

export interface History<T> {
  past: Step<T>[];
  present: T;
  future: Step<T>[];
  /** The last change, when it lost work: said with a way back. */
  loss: Loss | null;
  /** Changes with the same key in a row (a name typed) are one step. */
  merge: string | null;
}

export interface Recorded {
  loss?: Loss;
  merge?: string;
}

export const startHistory = <T>(present: T): History<T> => ({
  past: [],
  present,
  future: [],
  loss: null,
  merge: null,
});

/**
 * The steps as they were left, when they lead to the drawing kept: another tab may have changed that
 * since. With nothing kept (no storage), they are all there is of it.
 */
export const resumed = <T>(
  left: History<T> | null,
  kept: string | null,
): History<T> | null =>
  left && (kept === null || JSON.stringify(left.present) === kept)
    ? left
    : null;

export function record<T>(
  h: History<T>,
  next: T,
  { loss, merge }: Recorded = {},
): History<T> {
  if (Object.is(next, h.present)) return h;
  if (merge && !loss && merge === h.merge)
    return { ...h, present: next, future: [] };
  const past = [...h.past, { state: h.present, loss: loss ?? null }].slice(
    -HISTORY_CAP,
  );
  return {
    past,
    present: next,
    future: [],
    loss: loss ?? null,
    merge: merge ?? null,
  };
}

export function undo<T>(h: History<T>): History<T> {
  const last = h.past.at(-1);
  if (!last) return h;
  return {
    past: h.past.slice(0, -1),
    present: last.state,
    future: [{ state: h.present, loss: last.loss }, ...h.future],
    loss: null,
    merge: null,
  };
}

export function redo<T>(h: History<T>): History<T> {
  const [next, ...future] = h.future;
  if (!next) return h;
  return {
    past: [...h.past, { state: h.present, loss: next.loss }],
    present: next.state,
    future,
    loss: null,
    merge: null,
  };
}

/** What an undo would take back, if it lost work. */
export const wouldUndo = <T>(h: History<T>): Loss | null =>
  h.past.at(-1)?.loss ?? null;
/** What a redo would bring back, if it lost work. */
export const wouldRedo = <T>(h: History<T>): Loss | null =>
  h.future[0]?.loss ?? null;
