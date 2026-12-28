import { describe, expect, it, vi } from "vitest";
import { whileBusy } from "./busy";

describe("a button that starts something slow", () => {
  it("does its work once, and answers no other click until it is done", () => {
    const act = vi.fn();
    whileBusy(false, act).onClick();
    whileBusy(true, act).onClick();
    expect(act).toHaveBeenCalledTimes(1);
  });

  it("says it is busy without being disabled, which would drop the keyboard focus on it", () => {
    expect(whileBusy(true, () => {})).toMatchObject({ "aria-disabled": true });
    expect(whileBusy(true, () => {})).not.toHaveProperty("disabled");
    expect(whileBusy(false, () => {})["aria-disabled"]).toBeUndefined();
  });
});
