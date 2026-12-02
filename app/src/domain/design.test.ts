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
  connectsTo,
  designFrom,
  designSlug,
  designSnapshot,
  emptyDesign,
  leftOutOf,
  nameProblem,
  targetsFor,
  typedName,
  parseDesign,
  refusal,
  removeComponent,
  renameComponent,
  verbsFor,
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
    expect(leftOutOf(ix, "checkout", "prod")).toEqual(expect.arrayContaining(["checkout-alb", "checkout-orders-db"]));
    expect(leftOutOf(ix, "checkout", "prod")).not.toContain("checkout-email-sender");
    // A REST API is another resource than the HTTP APIs a design draws.
    expect(designFrom(ix, "search", "prod").components.map((c) => c.kind)).not.toContain("http_api");
    expect(leftOutOf(ix, "search", "prod")).toContain("search-public-api");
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
