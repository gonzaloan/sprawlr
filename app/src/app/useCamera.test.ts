import { describe, expect, it } from "vitest";
import { leastFor } from "./useCamera";

describe("how far out a place is framed at most", () => {
  it("opens the account close enough to read and a flow or an app a little further out", () => {
    expect(leastFor({ kind: "overview" })).toBe(0.6);
    // Far enough out for a whole flow, as checkout's with its third parties, while names grow to read.
    expect(leastFor({ kind: "flow", id: "f" })).toBe(0.4);
    expect(leastFor({ kind: "app", name: "checkout" })).toBe(0.4);
  });
});
