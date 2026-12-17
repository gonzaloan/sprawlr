import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import cases from "../../../crates/sprawlr-iac/tests/design-checks.json";
import { buildIndex } from "./graph";
import { canvasModel, type CanvasBox, type CanvasItem } from "./canvas";
import type { Snapshot } from "./types";
import {
  addComponent,
  checkDesign,
  connect,
  connectionChoices,
  connectsTo,
  designFrom,
  designSlug,
  designSnapshot,
  emptyDesign,
  startingFrom,
  startNoteSaid,
  startableApps,
  partsKept,
  nameProblem,
  targetsFor,
  typedName,
  parseDesign,
  refusal,
  refusedSources,
  refusedTargets,
  removeComponent,
  sourcesFor,
  renameComponent,
  verbsFor,
  verbPhrase,
  type Design,
} from "./design";

const orders = (): Design => {
  let d = emptyDesign("us-east-1");
  d = addComponent(d, "http_api", "orders-api");
  d = addComponent(d, "lambda_function", "create-order");
  d = addComponent(d, "dynamo_table", "orders");
  d = addComponent(d, "sqs_queue", "emails");
  d = addComponent(d, "lambda_function", "send-email");
  const id = (name: string) => d.components.find((c) => c.name === name)!.id;
  d = connect(d, id("orders-api"), id("create-order"), "routes_to");
  d = connect(d, id("create-order"), id("orders"), "writes");
  d = connect(d, id("create-order"), id("emails"), "publishes");
  return connect(d, id("emails"), id("send-email"), "delivers_to");
};

const nameOf = (d: Design, id: string) => d.components.find((c) => c.id === id)!.name;

const tiles = (items: CanvasItem[]): string[] =>
  items.flatMap((i) => (i.kind === "tile" ? [i.node.name] : i.kind === "box" ? tiles((i as CanvasBox).children) : []));

describe("a design", () => {
  it("offers only the connections the code can be written for", () => {
    expect(verbsFor("lambda_function", "dynamo_table")).toEqual(["reads", "writes"]);
    expect(verbsFor("http_api", "lambda_function")).toEqual(["routes_to"]);
    expect(verbsFor("sns_topic", "sqs_queue")).toEqual(["delivers_to"]);
    expect(verbsFor("dynamo_table", "lambda_function")).toEqual([]);
    expect(refusal("dynamo_table", "lambda_function")).toMatch(/Tables and buckets/);
  });

  it("says what AWS would refuse in a name before it is drawn", () => {
    const d = orders();
    expect(nameProblem(d, "lambda_function", "price-order")).toBeNull();
    expect(nameProblem(d, "lambda_function", "price order")).toMatch(/letters, digits, hyphens or underscores/);
    expect(nameProblem(d, "dynamo_table", "ab")).toMatch(/3 to 64/);
    expect(nameProblem(d, "sqs_queue", "Emails")).toMatch(/already/);
    expect(nameProblem(d, "sqs_queue", "1emails")).toMatch(/starting with a letter/);
  });

  it("answers the generator's cases exactly as it does", () => {
    for (const c of cases as { why: string; design: Design; error: string | null }[]) expect(checkDesign(c.design), c.why).toBe(c.error);
  });

  it("offers an API no second function to route to", () => {
    const d = orders();
    const api = d.components.find((c) => c.kind === "http_api")!.id;
    expect(targetsFor(addComponent(d, "lambda_function", "other"), api)).toEqual([]);
  });

  it("refuses what the generator refuses, with the same reasons", () => {
    expect(checkDesign(orders())).toBeNull();
    const d = orders();
    const api = d.components[0].id;
    const fn = addComponent(d, "lambda_function", "other");
    const other = fn.components.at(-1)!.id;
    expect(checkDesign(connect(fn, api, other, "routes_to"))).toMatch(/one function/);
    expect(checkDesign({ ...d, region: "mars" })).toMatch(/mars/);
  });

  it("offers as targets only what a component can still connect to, and how", () => {
    const d = orders();
    const id = (name: string) => d.components.find((c) => c.name === name)!.id;
    const named = (t: { id: string; verbs: string[] }) => `${d.components.find((c) => c.id === t.id)!.name}:${t.verbs.join("+")}`;
    expect(targetsFor(d, id("create-order")).map(named)).toEqual(["orders:reads", "send-email:invokes"]);
    expect(targetsFor(d, id("orders"))).toEqual([]);
    // send-email publishing to emails, or invoking create-order, would bring its work back to it.
    expect(targetsFor(d, id("send-email")).map(named)).toEqual(["orders:reads+writes"]);
    expect(connectsTo("dynamo_table")).toMatch(/Tables and buckets/);
  });

  it("offers what could connect into a component just added: what calls it is usually drawn already", () => {
    let d = emptyDesign("us-east-1");
    d = addComponent(d, "http_api", "orders-api");
    d = addComponent(d, "lambda_function", "create-order");
    const id = (name: string) => d.components.find((c) => c.name === name)!.id;
    const named = (t: { id: string; verbs: string[] }) => `${d.components.find((c) => c.id === t.id)!.name}:${t.verbs.join("+")}`;
    expect(targetsFor(d, id("create-order"))).toEqual([]);
    expect(sourcesFor(d, id("create-order")).map(named)).toEqual(["orders-api:routes_to"]);
    d = connect(d, id("orders-api"), id("create-order"), "routes_to");
    d = addComponent(d, "sqs_queue", "order-jobs");
    expect(sourcesFor(d, id("order-jobs")).map(named)).toEqual(["create-order:publishes"]);
    // Once create-order sends to it, nothing else drawn can.
    expect(sourcesFor(connect(d, id("create-order"), id("order-jobs"), "publishes"), id("order-jobs"))).toEqual([]);
  });

  it("puts what comes in before what goes out, each as the sentence the drawing will read", () => {
    let d = emptyDesign("us-east-1");
    d = addComponent(d, "http_api", "orders-api");
    d = addComponent(d, "lambda_function", "create-order");
    const id = (name: string) => d.components.find((c) => c.name === name)!.id;
    d = connect(d, id("orders-api"), id("create-order"), "routes_to");
    d = addComponent(d, "sqs_queue", "order-jobs");
    expect(connectionChoices(d, id("order-jobs")).map((c) => c.text)).toEqual(["create-order sends to order-jobs", "order-jobs delivers to create-order"]);
    const [first] = connectionChoices(d, id("order-jobs"));
    expect([first.from, first.to, first.verb, first.way]).toEqual([id("create-order"), id("order-jobs"), "publishes", "in"]);
  });

  it("puts the likeliest first: what waits for a consumer, then the newest component, a first writer before a reader", () => {
    let d = emptyDesign("us-east-1");
    d = addComponent(d, "http_api", "orders-api");
    d = addComponent(d, "lambda_function", "create-order");
    const id = (name: string) => d.components.find((c) => c.name === name)!.id;
    d = connect(d, id("orders-api"), id("create-order"), "routes_to");
    d = addComponent(d, "sqs_queue", "order-jobs");
    d = connect(d, id("create-order"), id("order-jobs"), "publishes");
    d = addComponent(d, "lambda_function", "process-order");
    expect(connectionChoices(d, id("process-order"))[0].text).toBe("order-jobs delivers to process-order");
    d = connect(d, id("order-jobs"), id("process-order"), "delivers_to");
    d = addComponent(d, "dynamo_table", "orders");
    expect(connectionChoices(d, id("orders"))[0].text).toBe("process-order writes orders");
    d = connect(d, id("process-order"), id("orders"), "writes");
    // A queue waiting for its consumer comes before a newer component: a table added after it.
    let t = emptyDesign("us-east-1");
    t = addComponent(t, "lambda_function", "create-order");
    t = addComponent(t, "sqs_queue", "order-jobs");
    const tid = (name: string) => t.components.find((c) => c.name === name)!.id;
    t = connect(t, tid("create-order"), tid("order-jobs"), "publishes");
    t = addComponent(t, "dynamo_table", "audit");
    t = addComponent(t, "lambda_function", "process-order");
    expect(connectionChoices(t, tid("process-order"))[0].text).toBe("order-jobs delivers to process-order");
    // Once something writes it, reading is as likely: the newest component still comes first.
    expect(connectionChoices(d, id("orders")).map((c) => c.text)).toEqual(["process-order reads orders", "create-order reads orders", "create-order writes orders"]);
  });

  it("never offers a loop, even while the design has another problem (a name being typed)", () => {
    const d = { ...orders(), name: "" };
    const id = (name: string) => d.components.find((c) => c.name === name)!.id;
    expect(targetsFor(d, id("send-email")).map((t) => t.id)).toEqual([id("orders")]);
  });

  it("starts from an app whose names differ only in _ or - with names the code tells apart", () => {
    const node = (id: string, name: string) => ({
      id, kind: { type: "lambda_function" }, name, account: null, region: "us-east-1", parent: null, aliases: [],
      app: { value: "x", method: "tag", confidence: 1 }, env: null, tags: {}, attrs: null, health: "ok",
    });
    const ix = buildIndex({ taken_at: "", nodes: [node("a", "orders_api"), node("b", "orders-api")], edges: [] } as unknown as Snapshot);
    const d = designFrom(ix, "x", null);
    expect(d.components.map((c) => c.name)).toEqual(["orders_api", "orders-api-2"]);
    expect(checkDesign(d)).toBeNull();
  });

  it("turns spaces into hyphens as a name is typed", () => {
    expect(typedName("create order ")).toBe("create-order-");
  });

  it("removing a component removes its connections; renaming keeps them", () => {
    const d = orders();
    const fn = d.components.find((c) => c.name === "create-order")!.id;
    expect(removeComponent(d, fn).connections).toHaveLength(1);
    const renamed = renameComponent(d, fn, "place-order");
    expect(renamed.connections).toEqual(d.connections);
    expect(renamed.components.find((c) => c.id === fn)!.name).toBe("place-order");
  });

  it("is drawn like an account: users, AWS Cloud, the region, its components and lines", () => {
    const ix = buildIndex(designSnapshot(orders()));
    const m = canvasModel(ix, { env: null, flows: [] });
    expect(tiles(m.roots).sort()).toEqual(["Internet", "create-order", "emails", "orders", "orders-api", "send-email"].sort());
    const line = (from: string, to: string) => m.lines.find((l) => ix.byId.get(l.from)?.name === from && ix.byId.get(l.to)?.name === to);
    expect(line("emails", "send-email")?.verbs).toEqual(["delivers to"]);
    expect(line("create-order", "orders")?.verbs).toEqual(["writes"]);
    expect(line("orders-api", "create-order")?.verbs).toEqual(["routes to"]);
  });

  it("starts from an app with its serverless parts and how they talk", () => {
    const ix = buildIndex(demo as unknown as Snapshot);
    const d = designFrom(ix, "billing", "prod");
    expect(d.name).toBe("billing");
    expect(d.components.length).toBeGreaterThan(0);
    expect(d.components.every((c) => nameProblem({ ...d, components: d.components.filter((o) => o !== c) }, c.kind, c.name) === null)).toBe(true);
    expect(checkDesign(d)).toBeNull();
    expect(d.connections.length).toBeGreaterThan(0);

    const checkout = designFrom(ix, "checkout", "prod");
    const named = (id: string) => checkout.components.find((c) => c.id === id)!.name;
    const lines = checkout.connections.map((l) => `${named(l.from)} ${l.verb} ${named(l.to)}`);
    expect(lines).toContain("checkout-notifications delivers_to checkout-email-sender");

    expect(d.components.map((c) => c.name)).toContain("InvoiceProcessor");
    const left = (app: string) => startingFrom(ix, app, "prod").left.map((x) => x.name);
    expect(left("checkout")).toEqual(expect.arrayContaining(["checkout-alb", "checkout-orders-db"]));
    expect(left("checkout")).not.toContain("checkout-email-sender");
    // A REST API is another resource than the HTTP APIs a design draws.
    expect(designFrom(ix, "search", "prod").components.map((c) => c.kind)).not.toContain("http_api");
    expect(left("search")).toContain("search-public-api");
  });

  it("says what starting from an app brings from other apps and leaves out, each with why", () => {
    const ix = buildIndex(demo as unknown as Snapshot);
    const billing = startingFrom(ix, "billing", "prod");
    expect(billing.added).toEqual([{ name: "checkout-order-events", app: "checkout", why: "it delivers to InvoiceProcessor" }]);
    expect(billing.left).toEqual([
      { name: "MonthlyClose", why: "Step Functions state machines can't be drawn yet" },
      { name: "api.stripe.com", why: "outside your AWS account" },
    ]);
    // What only IAM allows is not how it talks: platform-events is neither added nor left out.
    expect(JSON.stringify(billing)).not.toContain("platform-events");
    expect(startingFrom(ix, "checkout", "prod").left).toContainEqual({ name: "checkout-orders-db", why: "it runs in a VPC, which a design doesn't hold yet" });
    expect(startingFrom(ix, "search", "prod").left).toContainEqual({ name: "search-public-api", why: "a REST API: a design draws HTTP APIs" });
  });

  it("never lists the internet as left out: an HTTP API of a design is public already", () => {
    const snap = demo as unknown as Snapshot;
    const http = { ...snap, nodes: snap.nodes.map((n) => (n.name === "search-public-api" ? { ...n, attrs: { ...(n.attrs ?? {}), protocol: "HTTP" } } : n)) };
    const note = startingFrom(buildIndex(http as Snapshot), "search", "prod");
    expect(note.left.map((x) => x.name)).not.toContain("Internet");
  });

  it("says a start's note in two sentences, naming an app only when there is one", () => {
    const ix = buildIndex(demo as unknown as Snapshot);
    expect(startNoteSaid(startingFrom(ix, "billing", "prod"))).toEqual([
      "Added from other apps, as new resources: checkout-order-events, from checkout (it delivers to InvoiceProcessor).",
      "Not drawn: MonthlyClose (Step Functions state machines can't be drawn yet); api.stripe.com (outside your AWS account).",
    ]);
    const search = startingFrom(ix, "search", "prod");
    const bus = search.added.find((x) => x.name === "platform-events")!;
    expect(bus.app).toBeNull();
    expect(startNoteSaid(search)[0]).toContain(`platform-events (${bus.why})`);
    expect(startNoteSaid({ added: [], left: [] })).toEqual([]);
  });

  it("offers to start only from an app it can redraw mostly and connected, saying how much of it", () => {
    const ix = buildIndex(demo as unknown as Snapshot);
    // checkout keeps 3 of its 7 parts, without its API, load balancer or database; search 2 of 4,
    // without its API or index; reporting keeps no connection without its worker.
    const offered = startableApps(ix, ["checkout", "billing", "reporting", "search"], "prod");
    expect(offered).toEqual([{ app: "billing", kept: 4, of: 5 }]);
    expect(partsKept(offered[0])).toBe("billing, 4 of its 5 parts");
    expect(partsKept({ app: "orders", kept: 3, of: 3 })).toBe("orders, all its parts");
  });

  it("names its files the way the generator does", () => {
    expect(designSlug("Orders Service!")).toBe("orders-service");
    expect(designSlug("  ")).toBe("app");
  });

  it("reads back what was kept, and nothing that isn't a design", () => {
    expect(parseDesign(JSON.stringify(orders()))).toEqual(orders());
    expect(parseDesign("{\"name\": 3}")).toBeNull();
    expect(parseDesign("not json")).toBeNull();
  });
});

describe("how a connection reads", () => {
  it("says a function sends to a queue, as SQS does, and publishes to a topic or a bus", () => {
    expect(verbPhrase("publishes", "sqs_queue")).toBe("sends to");
    expect(verbPhrase("publishes", "sns_topic")).toBe("publishes to");
    expect(verbPhrase("publishes", "event_bus")).toBe("publishes to");
    expect(verbPhrase("reads", "dynamo_table")).toBe("reads");
  });
});

describe("what a component is not offered", () => {
  it("names the components of a kind it could connect to that a rule keeps out, and why", () => {
    const d = orders();
    const api = d.components.find((c) => c.name === "orders-api")!.id;
    const refused = refusedTargets(d, api);
    // The API already routes to create-order; send-email is a function too, but an API routes to one.
    expect(refused.map((r) => nameOf(d, r.id))).toEqual(["send-email"]);
    expect(refused[0].why).toMatch(/routes to one function/);
  });

  it("refuses a loop without asking to remove a connection that isn't drawn yet", () => {
    const d = orders();
    const sender = d.components.find((c) => c.name === "send-email")!.id;
    const loop = refusedTargets(d, sender).find((r) => nameOf(d, r.id) === "create-order")!;
    expect(loop.why).toMatch(/without end/);
    expect(loop.why).not.toMatch(/Remove one/);
  });

  it("never offers a source that would close a loop, and says why without asking to remove a connection", () => {
    const d = orders();
    const target = d.components.find((c) => c.name === "create-order")!.id;
    expect(sourcesFor(d, target).map((s) => nameOf(d, s.id))).not.toContain("send-email");
    const loop = refusedSources(d, target).find((r) => nameOf(d, r.id) === "send-email")!;
    expect(loop.why).toMatch(/without end/);
    expect(loop.why).not.toMatch(/Remove one/);
  });

  it("says nothing of kinds it never connects to: its one sentence covers those", () => {
    const d = orders();
    const table = d.components.find((c) => c.name === "orders")!.id;
    expect(refusedTargets(d, table)).toEqual([]);
  });
});
