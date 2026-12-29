import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import { backTo, buildIndex, lettingGo, fromHash, HOME, insightsOf, openingGroup, panelFor, picking, placeIn, placeOfFound, switchedTo, popped, pushed, resolve, startAt, stepBack, toHash, viewBackTo, waysAt, waysIn, type Snapshot, type Way, type Whereabouts } from ".";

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

  it("carry the environment shown, every environment included, so a reload or a shared link keeps it", () => {
    const api = byName("checkout-api").id;
    const inDev: Whereabouts = { ...at({ kind: "app", name: "checkout" }, api), env: "dev" };
    const everywhere: Whereabouts = { ...HOME, env: null };
    expect(fromHash(toHash(inDev))).toEqual(inDev);
    expect(fromHash(toHash(everywhere))).toEqual(everywhere);
    expect(toHash({ ...HOME, env: "prod" })).toBe("#/?env=prod");
    expect(toHash(everywhere)).toBe("#/?env=all");
    expect(fromHash("#/").env).toBeUndefined();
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

  it("keeps the environment it names", () => {
    expect(resolve(ix, flows, { ...at({ kind: "app", name: "checkout" }), env: "dev" }).env).toBe("dev");
    expect(resolve(ix, flows, { ...at({ kind: "app", name: "nope" }), env: null })).toEqual({ ...HOME, env: null });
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

  it("leaves a design only from its panel: Escape lets go of what is picked, no more", () => {
    expect(stepBack(at({ kind: "design" }, "c1"))).toEqual(at({ kind: "design" }));
    expect(stepBack(at({ kind: "design" }))).toBeNull();
  });

  it("closes a line first, back to the component it was opened from", () => {
    const api = byName("checkout-api").id;
    const withLine = { ...at({ kind: "overview" }, api), line: "a>b" };
    expect(fromHash(toHash(withLine))).toEqual(withLine);
    expect(stepBack(withLine)).toEqual(at({ kind: "overview" }, api));
  });

  it("goes from a component to the group it was opened from, then to the place", () => {
    const api = byName("checkout-api").id;
    const list = openingGroup(at({ kind: "overview" }), "group:box:x:dynamo_table");
    const member = picking(list, api, true);
    expect(fromHash(toHash(member))).toEqual(member);
    expect(stepBack(member)).toEqual(list);
    expect(picking(member, null)).toEqual(list);
    expect(stepBack(list)).toEqual(at({ kind: "overview" }));
  });

  it("closes a group's list when a component is picked anywhere else", () => {
    const api = byName("checkout-api").id;
    const list = openingGroup(at({ kind: "overview" }, api), "group:box:x:dynamo_table");
    expect(list.selected).toBeNull();
    expect(picking(list, api)).toEqual(at({ kind: "overview" }, api));
    expect(picking(list, null)).toEqual(at({ kind: "overview" }));
  });

  it("opens what is found where the diagram is, unless that shows nothing of it", () => {
    const app = { kind: "app" as const, name: "checkout" };
    expect(placeOfFound(app, false)).toEqual(app);
    expect(placeOfFound(app, true)).toEqual({ kind: "overview" });
    expect(placeOfFound({ kind: "cleanup" }, true)).toEqual({ kind: "cleanup" });
    // A drawing has no panel for a component of the account.
    expect(placeOfFound({ kind: "design" }, false)).toEqual({ kind: "overview" });
  });
});

describe("the ways back a step carries", () => {
  const api = byName("checkout-api").id;
  const db = byName("checkout-orders-db").id;
  const flow = { kind: "flow" as const, id: flows[0].id };
  const list = at({ kind: "overview" }, null, true);
  /** The flow opened from the list, on the component where its errors start. */
  const toList: Way = { place: flow, node: api, origin: list, said: "What needs attention", view: "list" };
  /** The database, found while the flow was open. */
  const toFlow: Way = { place: null, node: db, origin: at(flow), said: "Steps of Web", view: "flow" };

  it("take the component a place opened on straight back: the steps were never open", () => {
    expect(stepBack(at(flow, api), toList)).toEqual(list);
    // A line opened over it closes first.
    expect(stepBack({ ...at(flow, api), line: "a>b" }, toList)).toEqual(at(flow, api));
  });

  it("go through the steps once they, or anything else there, were shown", () => {
    const [seen] = waysAt([toList], at(flow));
    expect(stepBack(at(flow, api), seen)).toEqual(at(flow));
    expect(stepBack(at(flow), seen)).toEqual(list);
    expect(waysAt([toList], at(flow, db))[0].node).toBeNull();
    expect(waysAt([toList], { ...at(flow, api), line: "a>b" })).toEqual([toList]);
  });

  it("close the list opened over the flow before leaving it", () => {
    const [seen] = waysAt([toList], at(flow, null, true));
    expect(stepBack(at(flow, null, true), seen)).toEqual(at(flow));
    expect(stepBack(at(flow, api, true), seen)).toEqual(at(flow, null, true));
  });

  it("take a component found to where it was looked for, and end when something else is picked", () => {
    expect(stepBack(at({ kind: "overview" }, db), toFlow)).toEqual(at(flow));
    expect(waysAt([toFlow], at({ kind: "overview" }, db))).toEqual([toFlow]);
    expect(waysAt([toFlow], at({ kind: "overview" }, api))).toEqual([]);
  });

  it("keep the ones under the last: a flow opened from a component found goes back to it, then on", () => {
    const fromDb: Way = { place: flow, node: null, origin: at({ kind: "overview" }, db), said: "checkout-orders-db", view: "db" };
    expect(waysAt([toFlow, fromDb], at(flow, api))).toEqual([toFlow, fromDb]);
    expect(waysAt([toFlow, fromDb], at({ kind: "cleanup" }))).toEqual([]);
    // Found inside a flow opened from the list: picking another component there still goes back to the list.
    expect(waysAt([toList, { ...toFlow, origin: at(flow) }], at(flow, api)).map((w) => w.view)).toEqual(["list"]);
  });

  it("lets go at once of all the components followed one from another, back to what the first closes to", () => {
    const over = { kind: "overview" as const };
    const cdn = byName("checkout-cdn").id;
    const followed = (from: Whereabouts, node: string): Way => ({ place: null, node, origin: from, said: "", view: node, followed: true });
    // Opened on the diagram, then two links.
    const two = [followed(at(over, api), db), followed(at(over, db), cdn)];
    expect(stepBack(at(over, cdn), two[1])).toEqual(at(over, db));
    expect(lettingGo({ here: at(over, cdn), ways: two })).toEqual({ here: at(over), ways: [] });
    // One link inside a flow: its steps, and the list the flow was opened from still behind them.
    const inFlow = lettingGo({ here: at(flow, db), ways: [{ ...toList, node: null }, followed(at(flow, api), db)] });
    expect(inFlow.here).toEqual(at(flow));
    expect(inFlow.ways.map((w) => w.view)).toEqual(["list"]);
    // From the component the flow opened on: the steps were never open.
    expect(lettingGo({ here: at(flow, db), ways: [toList, followed(at(flow, api), db)] })).toEqual({ here: list, ways: [] });
    // Found, not followed: it goes where it was looked for, as its way back does.
    expect(lettingGo({ here: at(over, db), ways: [toFlow] })).toEqual({ here: at(flow), ways: [] });
    expect(lettingGo({ here: at(over, api), ways: [] })).toEqual({ here: at(over), ways: [] });
  });

  it("name the view to go back to when a step lands where one of them started, and no other", () => {
    expect(viewBackTo([toList], { here: list, ways: [] })).toBe("list");
    expect(viewBackTo([toList], { here: HOME, ways: [] })).toBeNull();
    const nested = [toList, { ...toFlow, origin: at(flow, api) }];
    expect(viewBackTo(nested, { here: at(flow, api), ways: [toList] })).toBe("flow");
    expect(viewBackTo(nested, { here: list, ways: [] })).toBe("list");
    // The same whereabouts reached another way is another step.
    expect(viewBackTo(nested, { here: at(flow, api), ways: [] })).toBeNull();
  });

  it("are read from a history entry, one without them included", () => {
    expect(waysIn({ at: 1, ways: [toList] })).toEqual([toList]);
    expect(waysIn({ at: 1 })).toEqual([]);
    expect(waysIn(null)).toEqual([]);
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
  const none = { designing: false, line: false, selected: false, group: null, attention: false, flow: null, cleanup: false, app: null };

  it("shows the most specific thing open: a line, a component, the list, then the place", () => {
    expect(panelFor({ ...none, line: true, selected: true, attention: true, flow: "Web" })).toBe("connection");
    expect(panelFor({ ...none, selected: true, attention: true, flow: "Web" })).toBe("details");
    expect(panelFor({ ...none, group: "9 DynamoDB tables", attention: true })).toBe("group");
    expect(panelFor({ ...none, group: "9 DynamoDB tables", selected: true })).toBe("details");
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
    expect(backTo({ ...none, group: "9 DynamoDB tables", selected: true, flow: "Web" })).toBe("9 DynamoDB tables");
    expect(backTo({ ...none, group: "9 DynamoDB tables", flow: "Web" })).toBe("Steps of Web");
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

describe("where switching environment lands", () => {
  const web = () => flows.find((f) => f.name === "Web requests to checkout")!;
  const inEnv = (name: string, env: string) => snap.nodes.find((n) => n.name === name && n.env?.value === env)!.id;

  it("opens the same component of the other environment, when it has one", () => {
    const to = switchedTo(ix, flows, at({ kind: "overview" }, inEnv("checkout-api", "prod")), "dev");
    expect(to.here.selected).toBe(inEnv("checkout-api", "dev"));
    expect(to.closed).toBeNull();
  });

  it("says what closes when the other environment has nothing of it", () => {
    const db = switchedTo(ix, flows, at({ kind: "overview" }, inEnv("checkout-orders-db", "prod")), "dev");
    expect(db.here.selected).toBeNull();
    expect(db.closed).toBe("checkout-orders-db");
    const flow = switchedTo(ix, flows, at({ kind: "flow", id: web().id }), "dev");
    expect(flow.here.place).toEqual({ kind: "overview" });
    expect(flow.closed).toBe("Web requests to checkout");
  });

  it("comes back to where the environment was left", () => {
    const left = at({ kind: "flow", id: web().id }, inEnv("checkout-api", "prod"));
    expect(switchedTo(ix, flows, at({ kind: "overview" }), "prod", left)).toEqual({ here: left, closed: null });
    // What is probably not needed is the account's: switching environment with it open keeps it open.
    expect(switchedTo(ix, flows, at({ kind: "cleanup" }), "prod", left).here.place).toEqual({ kind: "cleanup" });
    // Opened since arriving, and there too: it stays, rather than close for what was there before.
    const app = at({ kind: "app", name: "checkout" });
    expect(switchedTo(ix, flows, app, "prod", HOME, true).here.place).toEqual(app.place);
    expect(switchedTo(ix, flows, at({ kind: "overview" }, inEnv("checkout-api", "dev")), "prod", left, true).here.selected).toBe(inEnv("checkout-api", "prod"));
    // Nothing of it there: where it was left beats an empty account.
    expect(switchedTo(ix, flows, at({ kind: "overview" }), "prod", left, true).here).toEqual(left);
    // Left where the snapshot no longer has it: as if never left.
    const gone = at({ kind: "flow", id: "nope" });
    expect(switchedTo(ix, flows, at({ kind: "overview" }), "prod", gone).here.place).toEqual({ kind: "overview" });
  });
});
