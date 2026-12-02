import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import { backTo, buildIndex, fromHash, HOME, insightsOf, panelFor, placeIn, popped, pushed, resolve, startAt, stepBack, toHash, type Snapshot, type Whereabouts } from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const flows = insightsOf(snap).flows;
const byName = (name: string) => snap.nodes.find((n) => n.name === name)!;
const at = (place: Whereabouts["place"], selected: string | null = null, attention = false): Whereabouts => ({ place, selected, attention });

describe("whereabouts in the URL", () => {
  it("round-trip through the hash", () => {
    const role = byName("checkout-api-task-role").id;
    const places: Whereabouts[] = [
      HOME,
      at({ kind: "app", name: "checkout" }, role),
      at({ kind: "overview" }, role),
      at({ kind: "flow", id: flows[0].id }),
      at({ kind: "cleanup" }),
      at({ kind: "design" }, "c2"),
      at({ kind: "overview" }, null, true),
    ];
    for (const w of places) expect(fromHash(toHash(w))).toEqual(w);
    expect(toHash(HOME)).toBe("#/");
    expect(toHash(at({ kind: "design" }))).toBe("#/design");
    expect(toHash(at({ kind: "overview" }, null, true))).toBe("#/?show=attention");
  });

  it("fall back to the whole account for a hash they do not know or cannot decode", () => {
    expect(fromHash("")).toEqual(HOME);
    expect(fromHash("#/nowhere/x")).toEqual(HOME);
    expect(fromHash("#/flow/%E0%A4%A")).toEqual(HOME);
  });

  it("keep links from before the single diagram working", () => {
    const api = byName("checkout-api").id;
    expect(fromHash("#/app/checkout?tab=architecture")).toEqual(at({ kind: "app", name: "checkout" }));
    expect(fromHash("#/?tab=docs")).toEqual(HOME);
    expect(fromHash(`#/resource/${encodeURIComponent(api)}`)).toEqual(at({ kind: "overview" }, api));
  });
});

describe("resolve", () => {
  it("keeps what the snapshot on screen has", () => {
    const role = byName("checkout-api-task-role").id;
    expect(resolve(ix, flows, at({ kind: "app", name: "checkout" }, role))).toEqual(at({ kind: "app", name: "checkout" }, role));
  });

  it("leaves a design's selection to the design: it is not in the account", () => {
    expect(resolve(ix, flows, at({ kind: "design" }, "c2"))).toEqual(at({ kind: "design" }, "c2"));
  });

  it("sends a place the snapshot lacks to the whole account, and drops a selection it lacks", () => {
    expect(resolve(ix, flows, at({ kind: "app", name: "nope" }))).toEqual(HOME);
    expect(resolve(ix, flows, at({ kind: "flow", id: "nope" }))).toEqual(HOME);
    expect(resolve(ix, flows, at({ kind: "app", name: "checkout" }, "nope"))).toEqual(at({ kind: "app", name: "checkout" }));
  });
});

describe("Escape", () => {
  it("closes a component first, then what needs attention, then the flow or app", () => {
    const api = byName("checkout-api").id;
    const flow = { kind: "flow", id: flows[0].id } as const;
    expect(stepBack(at(flow, api, true))).toEqual(at(flow, null, true));
    expect(stepBack(at(flow, null, true))).toEqual(at(flow));
    expect(stepBack(at(flow))).toEqual(HOME);
    expect(stepBack(HOME)).toBeNull();
  });
});

describe("history steps", () => {
  it("a new place adds a step and drops the ones ahead", () => {
    expect(pushed({ at: 2, last: 5 })).toEqual({ at: 3, last: 3 });
  });

  it("Back and Forward move along the steps", () => {
    expect(popped({ at: 3, last: 3 }, { at: 2 })).toEqual({ at: 2, last: 3 });
  });

  it("a hash typed in the address bar counts as a new step", () => {
    expect(popped({ at: 1, last: 4 }, null)).toEqual({ at: 2, last: 2 });
  });

  it("a reload starts where its history entry says", () => {
    expect(startAt({ at: 3 })).toEqual({ at: 3, last: 3 });
    expect(startAt(null)).toEqual({ at: 0, last: 0 });
  });
});

describe("the panel", () => {
  const none = { designing: false, line: false, selected: false, attention: false, flow: null, cleanup: false, app: null };

  it("shows the most specific thing open: a line, a component, the list, then the place", () => {
    expect(panelFor({ ...none, line: true, selected: true, attention: true, flow: "Web" })).toBe("connection");
    expect(panelFor({ ...none, selected: true, attention: true, flow: "Web" })).toBe("details");
    expect(panelFor({ ...none, attention: true, flow: "Web" })).toBe("attention");
    expect(panelFor({ ...none, flow: "Web" })).toBe("steps");
    expect(panelFor({ ...none, cleanup: true })).toBe("cleanup");
    expect(panelFor({ ...none, app: "checkout" })).toBe("app");
    expect(panelFor(none)).toBeNull();
    expect(panelFor({ ...none, designing: true, selected: true })).toBeNull();
  });

  it("says where closing goes back to: the list, the flow's steps, cleanup, the app", () => {
    expect(backTo({ ...none, attention: true, flow: "Web" })).toBe("What needs attention");
    expect(backTo({ ...none, flow: "Web" })).toBe("Steps of Web");
    expect(backTo({ ...none, cleanup: true })).toBe("Probably not needed");
    expect(backTo({ ...none, app: "checkout" })).toBe("checkout");
    expect(backTo(none)).toBeNull();
  });
});

describe("switching environment", () => {
  it("keeps a flow or an app only where the environment has it", () => {
    const web = flows.find((f) => f.name === "Web requests to checkout")!;
    expect(placeIn(ix, flows, { kind: "flow", id: web.id }, "prod")).toBe(true);
    expect(placeIn(ix, flows, { kind: "flow", id: web.id }, "dev")).toBe(false);
    expect(placeIn(ix, flows, { kind: "app", name: "billing" }, "dev")).toBe(false);
    expect(placeIn(ix, flows, { kind: "app", name: "reporting" }, "dev")).toBe(true);
    expect(placeIn(ix, flows, { kind: "overview" }, "dev")).toBe(true);
  });
});
