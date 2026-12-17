import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import {
  attentionOf,
  breaksOnDiagram,
  breakingTiles,
  buildIndex,
  canvasModel,
  chargedElsewhere,
  connectionOf,
  lineFor,
  flowErrors,
  flowsIn,
  frameFor,
  groupLabel,
  handsWorkOn,
  hasErrors,
  inNoEnv,
  groupOf,
  pressure,
  stageLabel,
  tileSignals,
  unusedIn,
  displayName,
  drawnFor,
  flowSteps,
  insightsOf,
  layerOf,
  legendKinds,
  litBy,
  ownLight,
  pluralOf,
  placeInFlow,
  search,
  stepBadges,
  talksOf,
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

describe("how a line reads", () => {
  it("says a function sends to a queue, as SQS does", () => {
    const m = canvasModel(ix, { env: "prod", flows });
    expect(line(m, "checkout-api", "checkout-order-events")?.verbs).toEqual(["sends to"]);
  });

  it("says a queue delivers to its consumer in the line's panel, as the flow's step does", () => {
    const m = canvasModel(ix, { env: "prod", flows });
    const c = connectionOf(m, ix, line(m, "reports-jobs", "reports-worker")!.id)!;
    expect(c.said.map((s) => [s.from, s.verb, s.to])).toEqual([[idOf("reports-jobs"), "delivers to", idOf("reports-worker")]]);
  });

  it("names whose policy is all that is known, when only IAM allows a line", () => {
    const m = canvasModel(ix, { env: "prod", flows });
    const c = connectionOf(m, ix, line(m, "reports-jobs", "reports-worker")!.id)!;
    expect(c.onlyAllowedFor).toBe(idOf("reports-worker"));
    expect(c.flows.map((f) => f.name)).toEqual(["Files uploaded to reports-uploads"]);
    expect(connectionOf(m, ix, line(m, "checkout-api", "checkout-order-events")!.id)!.onlyAllowedFor).toBeUndefined();
  });
});

describe("what a flow's caller sees", () => {
  it("is the most any component on its path saw: one failure shows at each of them", () => {
    const web = flow("Web requests to checkout");
    const errors = flowErrors(web, flowSteps(ix, web));
    const seen = new Map(errors.callerSees.map(([id, n]) => [displayName(ix.byId.get(id)!), Math.round(n)]));
    // The load balancer returns 12 5xx a day; checkout-api's 7 logged errors are among them.
    expect(seen.get("checkout-alb")).toBe(12);
    expect(seen.get("checkout-api")).toBe(7);
    expect(errors.unattributed).toBe(0);
    // What the caller sees and what fails where nobody waits are told apart.
    expect(Math.round(errors.seen)).toBe(12);
    expect(Math.round(errors.background)).toBe(26);
  });

  it("says where the caller sees them, how many have no cause sprawlr sees, and where the background fails", () => {
    const web = flow("Web requests to checkout");
    const errors = flowErrors(web, flowSteps(ix, web));
    expect(errors.seenAt).toBe(idOf("checkout-alb"));
    // 12 seen, 7 of them start at checkout-api: 5 with no cause sprawlr sees.
    expect(Math.round(errors.unexplained)).toBe(5);
    expect(errors.behind?.[0]).toBe(idOf("InvoiceProcessor"));
  });

  it("is nothing for a flow nobody calls: a schedule's errors are all in the background", () => {
    const close = flow("MonthlyClose runs");
    const failing = { ...close, errors_24h: 3, errors_at: [{ node: close.entry, count: 3 }] };
    const errors = flowErrors(failing, flowSteps(ix, failing));
    expect(errors.callerSees).toEqual([]);
    expect(errors.seen).toBe(0);
    expect(errors.behind).toEqual([close.entry, 3]);
  });
});

describe("errors a flow can't count", () => {
  it("are where its work runs with no error metric or logs, apart from what answers the caller", () => {
    const uploads = flow("Files uploaded to reports-uploads");
    expect(flowErrors(uploads, flowSteps(ix, uploads)).unmeasured).toEqual({ caller: [], background: [idOf("reports-worker")] });
    const web = flow("Web requests to checkout");
    expect(flowErrors(web, flowSteps(ix, web)).unmeasured).toEqual({ caller: [], background: [] });
  });
});

describe("a component whose errors come in with another flow", () => {
  it("says how many, with which flow, and how much more often that flow runs", () => {
    const [c] = chargedElsewhere(flow("MonthlyClose runs"), flows);
    expect(c.node).toBe(idOf("InvoiceProcessor"));
    expect(c.flow).toBe("Web requests to checkout");
    expect([Math.round(c.count), Math.round(c.total)]).toEqual([26, 26]);
    expect(c.oftener).toBeGreaterThan(100);
  });

  it("isn't said where the flow is charged with them itself", () => {
    expect(chargedElsewhere(flow("Web requests to checkout"), flows)).toEqual([]);
  });
});

describe("a security group", () => {
  it("lights what it guards, not what reaches it", () => {
    const m = canvasModel(ix, { env: "prod", flows });
    const sg = snap.nodes.find((n) => n.name === "checkout-alb-sg")!.id;
    expect(drawnFor(m, ix, sg)).toEqual([idOf("checkout-alb")]);
  });
});

describe("Find", () => {
  it("lists what is in the environment shown first", () => {
    expect(search(ix, "checkout-api", 8, "prod")[0].env?.value).toBe("prod");
    expect(search(ix, "checkout-api", 8, "dev")[0].env?.value).toBe("dev");
  });

  it("lists what the diagram draws before how it is set up (a security group, a role), unless named exactly", () => {
    expect(search(ix, "orders", 8, "prod")[0].name).toBe("checkout-orders-db");
    expect(search(ix, "checkout-api", 8, "prod").map((n) => n.name).slice(0, 2)).toEqual(["checkout-api", "checkout-api-sg"]);
    expect(search(ix, "orders-db-sg", 8, "prod")[0].name).toBe("orders-db-sg");
  });

  it("finds what Probably not needed lists, drawn or not", () => {
    expect(search(ix, "migration-2024").map((n) => n.name)).toContain("migration-2024-sg");
  });

  it("finds the gateways the diagram draws in a VPC, not only services", () => {
    expect(search(ix, "nat").map((n) => n.name)).toContain("nat-legacy-dev");
  });
});

describe("an environment", () => {
  it("draws only its own side of the account, and what that side talks to", () => {
    const m = canvasModel(ix, { env: "dev", flows: [] });
    const drawn = [...m.drawnAs.keys()].map((id) => ix.byId.get(id)!);
    const prod = drawn.filter((n) => n.env && n.env.value !== "dev");
    // A prod resource is drawn only when something in dev talks to it.
    const devIds = new Set(drawn.filter((n) => n.env?.value === "dev").map((n) => n.id));
    const touchesDev = (id: string) => snap.edges.some((e) => (e.from === id && devIds.has(e.to)) || (e.to === id && devIds.has(e.from)));
    expect(prod.filter((n) => !touchesDev(n.id)).map((n) => n.name)).toEqual([]);
    expect(drawn.some((n) => n.env?.value === "dev")).toBe(true);
  });

  it("has nothing to say about what it doesn't draw", () => {
    const m = canvasModel(ix, { env: "dev", flows: [] });
    const items = attentionOf(ix, insightsOf(snap), snap.findings ?? [], { env: "dev", app: null }).items;
    // Roles, keys and secrets are never tiles: what is said of them opens their panel.
    const drawable = (id: string) => layerOf(ix.byId.get(id)!) === "identity" || m.drawnAs.has(id);
    for (const x of items) expect(x.nodes.every(drawable), x.title).toBe(true);
  });

  it("draws the internet and third parties only when its side uses them", () => {
    const m = canvasModel(ix, { env: "dev", flows: [] });
    const devIds = new Set([...m.drawnAs.keys()].filter((id) => ix.byId.get(id)!.env?.value === "dev"));
    const shared = [...m.drawnAs.keys()].map((id) => ix.byId.get(id)!).filter((n) => !n.env && !inNoEnv(ix, n));
    for (const n of shared) expect(snap.edges.some((e) => (e.from === n.id && devIds.has(e.to)) || (e.to === n.id && devIds.has(e.from))), n.name).toBe(true);
  });

  it("draws what belongs to no environment and talks to none in each one, so nothing disappears", () => {
    for (const env of ["prod", "dev"]) expect(canvasModel(ix, { env, flows: [] }).drawnAs.has(idOf("legacy-export-job")), env).toBe(true);
    expect(inNoEnv(ix, ix.byId.get(idOf("checkout-cdn"))!)).toBe(false);
  });
});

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
    const unread = vpc.children.find((c): c is CanvasBox => c.kind === "box" && c.label === "Subnet not known")!;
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

  it("lights only what a key encrypts, not what those talk to", () => {
    const lit = litBy(m, ix, { node: idOf("data-key") })!;
    expect([...lit.tiles].sort()).toEqual([idOf("checkout-orders-db"), idOf("invoicepdfs")].sort());
    expect(lit.lines.size).toBe(0);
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
    // An app reached from the internet is framed with it, not with it cut at the edge.
    expect(frameFor(m, ix, { kind: "app", name: "checkout" }, [])).toContain("internet");
    // And with the third parties it calls, which it lights.
    expect(frameFor(m, ix, { kind: "app", name: "checkout" }, [])).toContain(idOf("hooks.slack.com"));
    // The account: who reaches it, what runs in AWS and the third parties it calls, none cut at an edge.
    const whole = frameFor(m, ix, { kind: "overview" }, [])!;
    expect(whole.slice(0, 2)).toEqual(["internet", "box:cloud"]);
    expect(whole).toContain(idOf("api.stripe.com"));
    expect(frameFor(m, ix, { kind: "cleanup" }, [])).toEqual(whole);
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
    // A schedule has no caller waiting.
    expect(stageLabel(flow("MonthlyClose runs"), 0)).toBe("When it runs");
    expect(hasErrors({ ...flow("MonthlyClose runs"), errors_24h: 0.0006 })).toBe(false);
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
    // The load balancer's 5xx reach the caller as much as checkout-api's logged errors.
    expect(e.callerSees.map(([id]) => id).sort()).toEqual([idOf("checkout-alb"), idOf("checkout-api")].sort());
    const steps = flowSteps(ix, web);
    expect([...e.failingSteps].map((n) => ix.byId.get(steps[n - 1].to)!.name).sort()).toEqual(["BillingStack-prod-InvoiceProcessor9F3A21-XK2", "checkout-alb", "checkout-api"]);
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

  it("gives the most common message where they are, and places every error at its component", () => {
    expect(e.top.get(idOf("InvoiceProcessor"))?.message.startsWith("Timeout calling")).toBe(true);
    // Metrics count where logs have no pattern (a load balancer's 5xx): nothing is left unplaced.
    expect(e.unattributed).toBe(0);
  });

  it("ties the caller's errors to the component that reaches its limit first, when one depends on the other", () => {
    const why = pressure(ix, e, idOf("checkout-orders-db"))!;
    expect(why).toEqual({ node: idOf("checkout-api"), verb: "writes" });
    expect(pressure(ix, e, idOf("InvoicesTable"))).toBeNull();
  });
});

describe("what breaks if a component fails", () => {
  it("is what depends on it and is drawn, never the internet", () => {
    const m = canvasModel(ix, { env: "prod", flows });
    const names = breaksOnDiagram(m, ix, idOf("checkout-orders-db")).map((id) => displayName(ix.byId.get(id)!));
    expect(names).toContain("checkout-api");
    expect(names).not.toContain("Internet");
    expect(names.every((x) => m.drawnAs.has(idOf(x)))).toBe(true);
  });

  it("rings on the diagram just what its panel lists", () => {
    const m = canvasModel(ix, { env: "prod", flows });
    const db = idOf("checkout-orders-db");
    const ringed = [...breakingTiles(m, ix, db)].map((t) => displayName(ix.byId.get(t)!)).sort();
    expect(ringed).toEqual(["checkout-alb", "checkout-api", "checkout-cdn"]);
    expect(ringed).toHaveLength(breaksOnDiagram(m, ix, db).length);
  });
});

describe("a line to something outside the account", () => {
  it("calls it, as the panel says", () => {
    const m = canvasModel(ix, { env: "prod", flows });
    expect(line(m, "InvoiceProcessor", "api.stripe.com")?.verbs).toEqual(["calls"]);
  });
});

describe("the legend", () => {
  it("explains only the kinds of line on the diagram shown", () => {
    const m = canvasModel(ix, { env: "prod", flows });
    expect(legendKinds(m.lines)).toEqual({ waits: true, later: true, iamOnly: true });
    expect(legendKinds(m.lines.filter((l) => !l.iamOnly))).toEqual({ waits: true, later: true, iamOnly: false });
    expect(legendKinds([])).toEqual({ waits: false, later: false, iamOnly: false });
  });
});

describe("where a component is in a flow", () => {
  it("is where the flow starts when it is its entry, even when a later step comes back to it", () => {
    const uploads = flow("Files uploaded to reports-uploads");
    expect(placeInFlow(ix, uploads, idOf("reports-uploads"))).toBe("starts here");
    expect(placeInFlow(ix, uploads, idOf("reports-worker"))).toBe("step 2");
    // Not reached by any step and not where it starts: nothing to say.
    expect(placeInFlow(ix, uploads, idOf("checkout-api"))).toBeNull();
  });
});

describe("a flow's background", () => {
  it("is counted only for a flow that hands work on to a queue or an event", () => {
    expect(handsWorkOn(flowSteps(ix, flow("Web requests to checkout")))).toBe(true);
    expect(handsWorkOn(flowSteps(ix, flow("API calls to search")))).toBe(false);
  });
});

describe("a kind's plural", () => {
  it("is written as it is said, not with an s added", () => {
    expect(pluralOf("IAM policy")).toBe("IAM policies");
    expect(pluralOf("IAM role")).toBe("IAM roles");
    expect(pluralOf("EventBridge bus")).toBe("EventBridge buses");
  });
});

describe("a component opened over a place", () => {
  const m = canvasModel(ix, { env: "prod", flows });
  const app = litBy(m, ix, { app: "checkout" })!;

  it("lights everything a key stands for when the place lights only part of it, so the diagram agrees with its panel", () => {
    const key = idOf("data-key");
    const stands = drawnFor(m, ix, key);
    expect(stands.some((id) => app.tiles.has(id)) && !stands.every((id) => app.tiles.has(id))).toBe(true);
    expect([...ownLight(m, ix, app, key)!.tiles].sort()).toEqual([...stands].sort());
  });

  it("keeps the place's lighting for a component inside it, and for one drawn nowhere", () => {
    expect(ownLight(m, ix, app, idOf("checkout-api"))).toBeNull();
    // A role nothing drawn uses lights nothing, over a place or not.
    const role = idOf("ci-deploy-2023");
    expect(drawnFor(m, ix, role)).toEqual([]);
    expect(ownLight(m, ix, app, role)).toBeNull();
    expect(ownLight(m, ix, null, role)).toBeNull();
    expect(ownLight(m, ix, app, null)).toBeNull();
  });
});

describe("a component's connections in its panel", () => {
  const said = (xs: { other: string; verb: string }[]) => xs.map((x) => `${x.verb} ${displayName(ix.byId.get(x.other)!)}`);

  it("says each the way its line does, in the direction it is drawn", () => {
    const worker = talksOf(ix, idOf("reports-worker"));
    expect(said(worker.into)).toContain("delivers to reports-jobs");
    expect(said(worker.out)).not.toContain("reads reports-jobs");
    const queue = talksOf(ix, idOf("reports-jobs"));
    expect(said(queue.out)).toEqual(expect.arrayContaining(["delivers to reports-worker", "sends to reports-jobs-dlq"]));
    expect(said(queue.into)).toContain("sends to reports-uploads");
  });

  it("says which environment a component of another one is in", () => {
    const db = talksOf(ix, idOf("checkout-orders-db"));
    const generator = [...db.into, ...db.allowed].find((t) => displayName(ix.byId.get(t.other)!) === "report-generator");
    expect(generator?.env).toBe("dev");
    expect(db.into.find((t) => displayName(ix.byId.get(t.other)!) === "checkout-api")?.env).toBeUndefined();
  });

  it("lists a connection to itself once", () => {
    const worker = idOf("reports-worker");
    const self = { ...snap.edges.find((e) => e.from === worker)!, to: worker, kind: "invokes" as const };
    const talks = talksOf(buildIndex({ ...snap, edges: [...snap.edges, self] }), worker);
    expect([...talks.into, ...talks.out, ...talks.allowed].filter((t) => t.edge === self)).toHaveLength(1);
  });

  it("puts what only IAM allows apart, as the diagram leaves it out", () => {
    const bus = talksOf(ix, idOf("platform-events"));
    expect(said(bus.into)).toEqual(["publishes to checkout-api"]);
    expect(said(bus.out)).toEqual(["delivers to search-indexer"]);
    expect(bus.allowed.map((x) => [x.way, displayName(ix.byId.get(x.other)!)])).toEqual([["in", "InvoiceProcessor"]]);
  });
});
