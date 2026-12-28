import { describe, expect, it } from "vitest";
import {
  HISTORY_CAP,
  record,
  redo,
  resumed,
  startHistory,
  undo,
  wouldRedo,
  wouldUndo,
} from "./history";

describe("design history", () => {
  it("comes back only to the drawing it leads to", () => {
    const left = record(startHistory("a"), "b");
    expect(resumed(left, JSON.stringify("b"))).toBe(left);
    // Another tab kept another drawing meanwhile: its steps are not these.
    expect(resumed(left, JSON.stringify("c"))).toBeNull();
    expect(resumed(left, null)).toBe(left);
    expect(resumed(null, JSON.stringify("b"))).toBeNull();
  });

  it("undoes and redoes several changes in order", () => {
    let h = startHistory("a");
    h = record(h, "b");
    h = record(h, "c");
    h = undo(h);
    expect(h.present).toBe("b");
    h = undo(h);
    expect(h.present).toBe("a");
    expect(undo(h)).toBe(h);
    h = redo(h);
    expect(h.present).toBe("b");
    h = redo(h);
    expect(h.present).toBe("c");
    expect(redo(h)).toBe(h);
  });

  it("a new change after an undo drops what could be redone", () => {
    let h = record(record(startHistory("a"), "b"), "c");
    h = record(undo(h), "d");
    expect(h.present).toBe("d");
    expect(h.future).toEqual([]);
    expect(undo(h).present).toBe("b");
  });

  it("says the last change that lost work, until anything else happens", () => {
    const removed = { said: "Removed api", kind: "remove" } as const;
    let h = record(startHistory("a"), "b", { loss: removed });
    expect(h.loss).toEqual(removed);
    expect(record(h, "c").loss).toBeNull();
    h = undo(h);
    expect(h.loss).toBeNull();
    expect(h.present).toBe("a");
  });

  it("names the change an undo would take back", () => {
    const start = { said: "Started from billing", kind: "start" } as const;
    let h = record(startHistory("a"), "b", { loss: start });
    h = record(h, "c");
    expect(wouldUndo(h)).toBeNull();
    expect(wouldUndo(undo(h))).toEqual(start);
    expect(wouldRedo(undo(undo(h)))).toEqual(start);
    expect(wouldUndo(undo(undo(h)))).toBeNull();
    expect(wouldUndo(startHistory("a"))).toBeNull();
  });

  it("folds consecutive changes with the same merge key into one step", () => {
    let h = startHistory("a");
    h = record(h, "ab", { merge: "rename:x" });
    h = record(h, "abc", { merge: "rename:x" });
    expect(h.present).toBe("abc");
    expect(undo(h).present).toBe("a");
  });

  it("does not fold changes of another key, or after an undo", () => {
    let h = record(startHistory("a"), "b", { merge: "rename:x" });
    h = record(h, "c", { merge: "rename:y" });
    expect(undo(h).present).toBe("b");
    h = record(undo(h), "d", { merge: "rename:x" });
    expect(undo(h).present).toBe("b");
  });

  it("ignores a change that changes nothing", () => {
    const h = startHistory("a");
    expect(record(h, "a")).toBe(h);
  });

  it(`keeps at most ${HISTORY_CAP} steps`, () => {
    let h = startHistory(0);
    for (let i = 1; i <= HISTORY_CAP + 10; i++) h = record(h, i);
    expect(h.past).toHaveLength(HISTORY_CAP);
    while (h.past.length) h = undo(h);
    expect(h.present).toBe(10);
  });
});
