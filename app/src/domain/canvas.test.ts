import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import {
  attentionOf,
  buildIndex,
  canvasModel,
  connectionOf,
  lineFor,
  flowErrors,
  flowsIn,
  frameFor,
  groupLabel,
  groupOf,
  pressure,
  stageLabel,
  tileSignals,
  unusedIn,
  displayName,
  drawnFor,
  flowSteps,
  insightsOf,
  litBy,
  stepBadges,
  type ArchEdge,
  type ArchNode,
  type CanvasBox,
  type CanvasItem,
  type CanvasModel,
  type Changes,
  type Snapshot,
} from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const flows = insightsOf(snap).flows;
const flow = (name: string) => flows.find((f) => f.name === name)!;
// Dev has its own checkout-api: these tests look at prod.
const idOf = (name: string) => snap.nodes.find((n) => (n.name === name || displayName(n) === name) && (!n.env || n.env.value === "prod"))!.id;

const all = (items: CanvasItem[]): CanvasItem[] => items.flatMap((i) => (i.kind === "box" ? [i, ...all(i.children)] : [i]));
const box = (m: CanvasModel, label: string) => all(m.roots).find((i): i is CanvasBox => i.kind === "box" && i.label === label)!;
const tiles = (items: CanvasItem[]) => items.flatMap((i) => (i.kind === "tile" ? [displayName(i.node)] : []));
const line = (m: CanvasModel, from: string, to: string) => m.lines.find((l) => l.from === idOf(from) && l.to === idOf(to));

describe("the account as one diagram", () => {
  const m = canvasModel(ix, { env: "prod", flows });

  it("puts the internet first, the AWS Cloud next and services outside AWS last", () => {
    const kinds = m.roots.map((r) => (r.kind === "box" ? r.box : displayName(r.kind === "tile" ? r.node : r.members[0])));
    expect(kinds[0]).toBe("Internet");
    expect(kinds[1]).toBe("cloud");
    expect(kinds.slice(2).sort()).toEqual(["api.stripe.com", "hooks.slack.com"]);
  });

  it("draws edge services in the AWS Cloud but outside any region", () => {
    const cloud = m.roots[1] as CanvasBox;
    expect(tiles(cloud.children)).toEqual(["checkout-cdn"]);
    expect(cloud.children.filter((c) => c.kind === "box").map((c) => (c as CanvasBox).label)).toEqual(["Region us-east-1"]);
    expect(cloud.detail).toBe("account 111122223333");
  });

  it("draws a VPC with its subnet tiers, naming their zones", () => {
    const vpc = box(m, "VPC prod-vpc");
    const pub = vpc.children.find((c): c is CanvasBox => c.kind === "box" && c.box === "public")!;
    const priv = vpc.children.find((c): c is CanvasBox => c.kind === "box" && c.box === "private")!;
    expect(tiles(pub.children)).toContain("checkout-alb");
    expect(tiles(priv.children)).toEqual(expect.arrayContaining(["checkout-api", "reports-worker", "checkout-orders-db"]));
    expect(pub.detail).toBe("us-east-1a · us-east-1b");
  });

  it("keeps what runs in a VPC in a subnet box, even when its subnets weren't read", () => {
    const vpc = box(m, "VPC prod-vpc");
    const unread = vpc.children.find((c): c is CanvasBox => c.kind === "box" && c.label === "Subnets not read")!;
    expect(tiles(unread.children)).toEqual(["search-products"]);
    expect(vpc.children.filter((c) => c.kind === "tile")).toEqual([]);
  });

  it("never draws IAM roles, keys or secrets: they are how a component is set up", () => {
    const layers = all(m.roots).flatMap((i) => (i.kind === "tile" ? [i.node.kind.type] : []));
    expect(layers).not.toContain("iam_role");
    expect(layers).not.toContain("kms_key");
    expect(layers).not.toContain("secret");
  });

  it("says when a component is configured Multi-AZ or Single-AZ", () => {
    const chip = (name: string) => all(m.roots).find((i) => i.kind === "tile" && displayName(i.node) === name);
    expect(chip("checkout-orders-db")).toMatchObject({ zones: "Multi-AZ" });
    // How many zones its subnets are in is in the panel; the tile keeps what the configuration says.
    expect(chip("checkout-alb")).not.toHaveProperty("zones");
  });

  it("draws one line per pair, with the strongest evidence", () => {
    const l = line(m, "checkout-api", "checkout-orders-db")!;
    expect(l.verbs).toEqual(["writes"]);
    expect(l.evidence).toBe("observed");
    expect(m.lines.filter((x) => x.from === l.from && x.to === l.to)).toHaveLength(1);
  });

  it("points delivery from a queue, topic or bus to its consumer, and marks it as later", () => {
    const q = line(m, "checkout-order-events", "InvoiceProcessor")!;
    expect(q.verbs).toEqual(["delivers to"]);
    expect(q.later).toBe(true);
    expect(line(m, "checkout-notifications", "hooks.slack.com")?.later).toBe(true);
    expect(line(m, "checkout-alb", "checkout-api")?.later).toBe(false);
  });

  it("marks a connection known only from IAM, so it is never drawn as configured", () => {
    expect(line(m, "reports-worker", "reports-output")?.iamOnly).toBe(true);
    expect(line(m, "checkout-alb", "checkout-api")?.iamOnly).toBe(false);
  });

  it("gives the same model for the same snapshot", () => {
    expect(JSON.stringify(canvasModel(ix, { env: "prod", flows }))).toBe(JSON.stringify(m));
  });
});

describe("a flow on the diagram", () => {
  const web = flow("Web requests to checkout");
  const steps = flowSteps(ix, web);
  const m = canvasModel(ix, { env: "prod", flows });

  it("numbers the steps in reading order, the internet's request first", () => {
    expect(steps).toHaveLength(14);
    expect(steps.map((s) => s.n)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect([displayName(ix.byId.get(steps[0].from)!), displayName(ix.byId.get(steps[0].to)!)]).toEqual(["Internet", "checkout-cdn"]);
    expect(steps.map((s) => s.stage)).toEqual([...steps.map((s) => s.stage)].sort((a, b) => a - b));
  });

  it("puts each step's number on the line it travels", () => {
    const badges = stepBadges(m, steps);
    const alb = line(m, "checkout-alb", "checkout-api")!;
    expect(badges.get(alb.id)).toEqual([3]);
    expect([...badges.values()].flat().sort((a, b) => a - b)).toEqual(steps.map((s) => s.n));
  });

  it("lights the flow's components and lines, and nothing else", () => {
    const lit = litBy(m, ix, { flow: web, steps })!;
    expect(lit.tiles.has(idOf("checkout-api"))).toBe(true);
    expect(lit.tiles.has(idOf("search-query-handler"))).toBe(false);
    expect(lit.lines.size).toBe(14);
  });
});

describe("an app on the diagram", () => {
  const m = canvasModel(ix, { env: "prod", flows });

  it("lights its components and what they talk to", () => {
    const lit = litBy(m, ix, { app: "billing" })!;
    expect(lit.tiles.has(idOf("InvoiceProcessor"))).toBe(true);
    expect(lit.tiles.has(idOf("api.stripe.com"))).toBe(true);
    expect(lit.tiles.has(idOf("search-query-handler"))).toBe(false);
  });
});

describe("finding something that is not drawn", () => {
  const m = canvasModel(ix, { env: "prod", flows });

  it("selects the components that use a secret", () => {
    expect(drawnFor(m, ix, idOf("checkout/prod/db-credentials"))).toEqual([idOf("checkout-api")]);
  });

  it("selects a component itself when it is drawn", () => {
    expect(drawnFor(m, ix, idOf("checkout-api"))).toEqual([idOf("checkout-api")]);
  });
});

describe("big accounts", () => {
  const node = (id: string, type: string, name = id): ArchNode => ({
    id,
    kind: { type },
    name,
    account: "1",
    region: "us-east-1",
    parent: null,
    aliases: [],
    app: null,
    env: null,
    tags: {},
    attrs: null,
    health: "unknown",
  });
  const edge = (from: string, to: string): ArchEdge => ({ from, to, kind: "invokes", evidence: [{ kind: "declared", source: "test", detail: null, seen_at: "" }] });
  const fns = Array.from({ length: 7 }, (_, i) => node(`fn${i}`, "lambda_function"));
  const big = buildIndex({ taken_at: "", nodes: [node("api", "api_gateway"), ...fns], edges: fns.map((f) => edge("api", f.id)) });

  it("collapses more than six components of one kind in a container into one tile", () => {
    const m = canvasModel(big, { env: null, flows: [] });
    const groups = all(m.roots).filter((i) => i.kind === "group");
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ label: "7 Lambda functions" });
    expect(m.lines).toHaveLength(1);
    expect(drawnFor(m, big, "fn3")).toEqual([groups[0].id]);
  });

  it("expands a group that something on screen needs", () => {
    const m = canvasModel(big, { env: null, flows: [], open: new Set(["fn3"]) });
    expect(all(m.roots).filter((i) => i.kind === "group")).toHaveLength(0);
    expect(m.lines).toHaveLength(7);
  });

  it("expands a group the person opened", () => {
    const first = canvasModel(big, { env: null, flows: [] });
    const group = all(first.roots).find((i) => i.kind === "group")!;
    const m = canvasModel(big, { env: null, flows: [], expanded: new Set([group.id]) });
    expect(all(m.roots).filter((i) => i.kind === "group")).toHaveLength(0);
  });
});

describe("what a line stands for", () => {
  const m = canvasModel(ix, { env: "prod", flows });

  it("lists the connections it draws, with their evidence", () => {
    const l = line(m, "checkout-alb", "checkout-api")!;
    const c = connectionOf(m, ix, l.id)!;
    expect(c.edges.map((e) => e.kind)).toEqual(["routes_to"]);
    expect(c.edges[0].evidence.map((e) => e.kind).sort()).toEqual(["declared", "observed"]);
    expect(c.flows.map((f) => f.name)).toContain("Web requests to checkout");
  });

  it("finds a consumer's read behind a queue's delivery", () => {
    const l = line(m, "checkout-order-events", "InvoiceProcessor")!;
    expect(connectionOf(m, ix, l.id)!.edges.map((e) => [e.kind, ix.byId.get(e.from)!.name.includes("InvoiceProcessor")])).toEqual([["reads", true]]);
  });

  it("finds the line a connection is drawn on, the way back from a component's list", () => {
    const l = line(m, "checkout-order-events", "InvoiceProcessor")!;
    const read = connectionOf(m, ix, l.id)!.edges[0];
    expect(lineFor(m, ix, read)).toBe(l.id);
  });
});

describe("what a tile flags", () => {
  const m = canvasModel(ix, { env: "prod", flows });
  const items = attentionOf(ix, insightsOf(snap), snap.findings ?? [], { env: "prod", app: null }).items;

  it("marks what needs acting on now, and what to plan for", () => {
    const s = tileSignals(m, ix, items, null);
    expect(s.get(idOf("InvoiceProcessor"))?.level).toBe("high");
    expect(s.get(idOf("checkout-order-events"))?.level).toBe("medium");
    expect(s.get(idOf("search-products"))).toBeUndefined();
  });

  it("marks what is new or changed since the last scan", () => {
    const changes = { rows: [{ tag: "new", label: "New", text: "", id: idOf("reports-output") }, { tag: "changed", label: "Changed", text: "", id: idOf("InvoiceProcessor") }] } as unknown as Changes;
    const s = tileSignals(m, ix, [], changes);
    expect(s.get(idOf("reports-output"))).toEqual({ change: "new" });
    // Its alarm keeps it marked too.
    expect(s.get(idOf("InvoiceProcessor"))).toEqual({ level: "high", change: "changed" });
  });
});

describe("connections IAM only allows", () => {
  const node = (id: string, type: string): ArchNode => ({ id, kind: { type }, name: id, account: "1", region: "us-east-1", parent: null, aliases: [], app: null, env: null, tags: {}, attrs: null, health: "unknown" });
  const ev = (kind: "declared" | "permitted") => [{ kind, source: "test", detail: null, seen_at: "" }];
  // fn reads the table (configured) and also may write it (IAM only).
  const mixed = buildIndex({
    taken_at: "",
    nodes: [node("fn", "lambda_function"), node("table", "dynamo_table")],
    edges: [
      { from: "fn", to: "table", kind: "reads", evidence: ev("declared") },
      { from: "fn", to: "table", kind: "writes", evidence: ev("permitted") },
    ],
  });

  it("never ride on a configured line", () => {
    const l = canvasModel(mixed, { env: null, flows: [] }).lines[0];
    expect(l.verbs).toEqual(["reads"]);
    expect(l.iamOnly).toBe(false);
  });

  it("say so when they are asked for next to a configured one", () => {
    const l = canvasModel(mixed, { env: null, flows: [], iamOnly: true }).lines[0];
    expect(l.verbs).toEqual(["reads", "writes (allowed by IAM)"]);
    expect(l.evidence).toBe("declared");
  });

  it("are drawn as their own kind of line when they are all there is", () => {
    const l = canvasModel(ix, { env: "prod", flows }).lines.find((x) => x.from === idOf("reports-worker") && x.to === idOf("reports-output"))!;
    expect(l.iamOnly).toBe(true);
    expect(l.evidence).toBe("permitted");
  });
});

describe("names of groups", () => {
  it("are plural the way people say them", () => {
    expect(groupLabel(7, "EventBridge bus")).toBe("7 EventBridge buses");
    expect(groupLabel(7, "Step Functions")).toBe("7 Step Functions state machines");
    expect(groupLabel(7, "Lambda function")).toBe("7 Lambda functions");
  });
});

describe("what the diagram frames", () => {
  const m = canvasModel(ix, { env: "prod", flows });
  const ins = insightsOf(snap);

  it("frames a flow's components, an app's, what is probably not needed, or everything", () => {
    const web = flow("Web requests to checkout");
    expect(frameFor(m, ix, { kind: "flow", id: web.id }, flowSteps(ix, web))).toContain(idOf("checkout-api"));
    expect(frameFor(m, ix, { kind: "app", name: "billing" }, [])).toContain(idOf("InvoiceProcessor"));
    // The account opens on what runs in AWS and who reaches it, so names are readable; third
    // parties around it are a pan away. What is probably not needed is dimmed in that same frame.
    expect(frameFor(m, ix, { kind: "overview" }, [])).toEqual(["internet", "box:cloud"]);
    expect(frameFor(m, ix, { kind: "cleanup" }, [])).toEqual(["internet", "box:cloud"]);
  });

  it("keeps what is probably not needed to the environment shown", () => {
    expect(unusedIn(ix, ins, "prod")).toHaveLength(4);
    expect(unusedIn(ix, ins, null)).toHaveLength(5);
  });

  it("keeps flows to the environment shown", () => {
    expect(flowsIn(flows, "prod").every((f) => f.env === null || f.env === "prod")).toBe(true);
    expect(flowsIn(flows, null)).toHaveLength(flows.length);
  });
});

describe("how a flow's steps are grouped", () => {
  it("reads a request as what answers the caller, then the background", () => {
    const web = flow("Web requests to checkout");
    expect([0, 1, 2].map((s) => stageLabel(web, s))).toEqual(["Answers the caller", "Then, in the background", "Later still"]);
    expect(stageLabel(flow("Files uploaded to reports-uploads"), 0)).toBe("When data arrives");
  });
});

describe("a flow's errors", () => {
  const web = flow("Web requests to checkout");
  const e = flowErrors(web, flowSteps(ix, web));

  it("names where most errors are, and whether the caller is the one waiting there", () => {
    expect(e.worst?.[0]).toBe(idOf("InvoiceProcessor"));
    expect(e.worstAnswers).toBe(false);
  });

  it("says what the caller sees, and on which steps", () => {
    expect(e.callerSees.map(([id]) => id)).toEqual([idOf("checkout-api")]);
    const steps = flowSteps(ix, web);
    expect([...e.failingSteps].map((n) => ix.byId.get(steps[n - 1].to)!.name).sort()).toEqual(["BillingStack-prod-InvoiceProcessor9F3A21-XK2", "checkout-api"]);
  });
});

describe("what else lights up", () => {
  const m = canvasModel(ix, { env: "prod", flows });

  it("lights a set of components without their lines", () => {
    const lit = litBy(m, ix, { nodes: [idOf("checkout-api"), idOf("checkout/prod/db-credentials")] })!;
    expect([...lit.tiles]).toEqual([idOf("checkout-api")]);
    expect(lit.lines.size).toBe(0);
  });

  it("lights an app's own components fully and what they talk to softly", () => {
    const lit = litBy(m, ix, { app: "billing" })!;
    expect(lit.soft?.has(idOf("api.stripe.com"))).toBe(true);
    expect(lit.soft?.has(idOf("InvoiceProcessor"))).toBe(false);
  });
});

describe("a group's tile", () => {
  it("is found by its id, with the name it shows", () => {
    const node = (id: string): ArchNode => ({ id, kind: { type: "lambda_function" }, name: id, account: "1", region: "us-east-1", parent: null, aliases: [], app: null, env: null, tags: {}, attrs: null, health: "unknown" });
    const big = buildIndex({ taken_at: "", nodes: Array.from({ length: 7 }, (_, i) => node(`fn${i}`)), edges: [] });
    const m = canvasModel(big, { env: null, flows: [] });
    expect(groupOf(m, m.drawnAs.get("fn0")!)?.label).toBe("7 Lambda functions");
    expect(groupOf(m, "nope")).toBeUndefined();
  });
});

describe("a flow's errors, explained", () => {
  const web = flow("Web requests to checkout");
  const e = flowErrors(web, flowSteps(ix, web));

  it("gives the most common message where they are, and how many no pattern explains", () => {
    expect(e.top.get(idOf("InvoiceProcessor"))?.message.startsWith("Timeout calling")).toBe(true);
    expect(e.unattributed).toBe(12);
  });

  it("ties the caller's errors to the component that reaches its limit first, when one depends on the other", () => {
    const why = pressure(ix, e, idOf("checkout-orders-db"))!;
    expect(why).toEqual({ node: idOf("checkout-api"), verb: "writes" });
    expect(pressure(ix, e, idOf("InvoicesTable"))).toBeNull();
  });
});
