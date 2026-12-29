import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import { buildIndex, displayName, doesHere, saidHere, setupOf, type Snapshot } from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const prod = (name: string) => snap.nodes.find((n) => (n.name === name || displayName(n) === name) && (!n.env || n.env.value === "prod"))!.id;

describe("what a component does here", () => {
  it("says what it sits behind and what it does, in that order", () => {
    const s = doesHere(ix, prod("checkout-api"))!;
    expect(s.startsWith("Behind checkout-alb.")).toBe(true);
    expect(s).toContain("Writes checkout-orders-db.");
    // A queue is sent to, as SQS says; a topic or a bus is published to.
    expect(s).toContain("Sends to checkout-order-events.");
    expect(s).toContain("Publishes to checkout-notifications and platform-events.");
  });

  it("says a front door is reached from the internet, not behind it", () => {
    expect(doesHere(ix, prod("checkout-cdn"))).toMatch(/^Reached from the internet\. Routes to /);
  });

  it("says what a key encrypts, which is all a key does", () => {
    expect(doesHere(ix, prod("data-key"))).toMatch(/^Encrypts checkout-orders-db and invoicepdfs\./);
  });

  it("says what a security group guards and what it lets in", () => {
    expect(doesHere(ix, prod("checkout-alb-sg"))).toBe("Guards checkout-alb. Lets in tcp 443 from the internet.");
  });

  it("says which of a security group's rules let the internet in, never all of them for one", () => {
    const sg = snap.nodes.find((n) => n.name === "checkout-alb-sg")!;
    const twoRules = { ...sg, attrs: { ...(sg.attrs as object), ingress: ["tcp 443", "tcp 5432"] } };
    const nodes = snap.nodes.map((n) => (n.id === sg.id ? twoRules : n));
    const said = (detail: string | null) => {
      const edges = snap.edges.map((e) => (e.from === "internet" && e.to === sg.id ? { ...e, evidence: e.evidence.map((v) => ({ ...v, detail })) } : e));
      return doesHere(buildIndex({ ...snap, nodes, edges } as Snapshot), sg.id);
    };
    expect(said("tcp 443")).toBe("Guards checkout-alb. Lets in tcp 443 from the internet, and tcp 5432.");
    // A scan that didn't say which rule is open says only that one is.
    expect(said(null)).toBe("Guards checkout-alb. Lets in tcp 443 and tcp 5432, at least one from the internet.");
  });

  it("says who writes and reads a store, which starts nothing itself", () => {
    const s = doesHere(ix, prod("checkout-orders-db"))!;
    expect(s).toContain("Written by checkout-api.");
  });

  it("says once who both reads and writes it, and that IAM is all there is to go by", () => {
    const n = (id: string, type: string) => ({ id, kind: { type }, name: id, tags: {}, attrs: null, health: "unknown" });
    const allowed = (kind: string) => ({ from: "api", to: "orders", kind, evidence: [{ kind: "permitted", source: "iam:role/api", detail: null, seen_at: "2026-11-24T10:00:00Z" }] });
    const small = buildIndex({ ...snap, nodes: [n("api", "lambda_function"), n("orders", "dynamo_table")], edges: [allowed("reads"), allowed("writes")] } as unknown as Snapshot);
    expect(doesHere(small, "orders")).toBe("Read and written by api. This is what IAM allows; none of it was seen in traffic.");
    expect(doesHere(small, "api")).toBe("Reads and writes orders. This is what IAM allows; none of it was seen in traffic.");
  });

  it("says how many of a kind it uses, as the diagram does, and once what it both reads and writes", () => {
    const n = (id: string, type: string) => ({ id, kind: { type }, name: id, tags: {}, attrs: null, health: "unknown" });
    const edge = (to: string, kind: string, evidence = "permitted") => ({ from: "api", to, kind, evidence: [{ kind: evidence, source: "x", detail: null, seen_at: null }] });
    const tables = ["t1", "t2", "t3", "t4"];
    const said = (edges: unknown[]) =>
      doesHere(buildIndex({ ...snap, nodes: [n("api", "lambda_function"), n("site", "s3_bucket"), ...tables.map((t) => n(t, "dynamo_table"))], edges } as unknown as Snapshot), "api");
    const seen = tables.flatMap((t) => [edge(t, "reads", "declared"), edge(t, "writes", "declared")]);
    expect(said([...seen, edge("site", "reads", "declared")])).toBe("Reads and writes 4 DynamoDB tables. Reads site.");
    expect(said([...tables.map((t) => edge(t, "reads", "declared")), edge("site", "reads", "declared")])).toBe("Reads site and 4 DynamoDB tables.");
    // Two or three are named: a count would say less.
    expect(said(tables.slice(0, 2).map((t) => edge(t, "reads", "declared")))).toBe("Reads t1 and t2.");
    // Known in different ways, they stay apart.
    expect(said([edge("t1", "reads", "declared"), edge("t1", "writes"), edge("site", "reads", "declared")])).not.toContain("Reads and writes");
  });

  it("reads a consumer as getting messages from its queue, as the queue delivers to it", () => {
    const s = doesHere(ix, prod("InvoiceProcessor"))!;
    expect(s).toContain("Gets messages from checkout-order-events.");
    expect(s).toContain("Calls api.stripe.com.");
    expect(s).toContain("Writes InvoicesTable.");
    expect(s).toContain("Invoked by MonthlyClose.");
  });

  it("leaves out what only IAM allows, unless IAM is all sprawlr knows", () => {
    expect(doesHere(ix, prod("InvoiceProcessor"))).not.toContain("platform-events");
    expect(doesHere(ix, prod("reports-worker"))).toContain("Gets messages from reports-jobs.");
  });

  it("uses the verbs its lines use, so the panel and the diagram say the same", () => {
    expect(doesHere(ix, prod("checkout-alb"))).toContain("Routes to checkout-api.");
    const close = doesHere(ix, prod("MonthlyClose"))!;
    expect(close).toContain("Invokes InvoiceProcessor and PdfRenderer.");
    expect(close).not.toContain("Delivers");
  });

  it("says a bus calls an API outside the account, as its line does", () => {
    const bus = prod("platform-events");
    const stripe = snap.edges.find((e) => e.to === "ext:api.stripe.com")!;
    const edges = [...snap.edges, { ...stripe, from: bus }];
    expect(doesHere(buildIndex({ ...snap, edges } as Snapshot), bus)).toContain("Calls api.stripe.com.");
  });

  it("reads a queue as getting messages and delivering them", () => {
    expect(doesHere(ix, prod("checkout-order-events"))).toBe("Gets messages from checkout-api. Delivers to InvoiceProcessor.");
  });

  it("says of a secret or a key what only IAM allows, as it does of anything else", () => {
    const made = (id: string, type: string) => ({ ...snap.nodes[0], id, name: id, kind: { type }, attrs: {} });
    const edge = (to: string, kind: string, evidence: string) => ({ from: "worker", to, kind, evidence: [{ kind: evidence, source: "iam:policy", detail: null, seen_at: "2026-11-20T10:00:00Z" }] });
    const two = buildIndex({
      ...snap,
      nodes: [made("worker", "ec2_instance"), made("token", "secret"), made("key", "kms_key")],
      edges: [edge("token", "uses_secret", "permitted"), edge("key", "encrypted_with", "declared")],
    } as unknown as Snapshot);
    expect(doesHere(two, "token")).toBe("Used by worker (allowed by IAM).");
    expect(doesHere(two, "key")).toBe("Encrypts worker.");
    expect([...setupOf(two, "worker").byIam]).toEqual(["token"]);
  });

  it("names what can be opened, so the panel makes each a way there", () => {
    const said = saidHere(ix, prod("checkout-order-events"))!;
    expect(said.map((p) => (typeof p === "string" ? p : p.text)).join("")).toBe("Gets messages from checkout-api. Delivers to InvoiceProcessor.");
    expect(said.filter((p) => typeof p !== "string")).toEqual([
      { id: prod("checkout-api"), text: "checkout-api" },
      { id: prod("InvoiceProcessor"), text: "InvoiceProcessor" },
    ]);
  });

  it("says a service outside the account is called, as its line does", () => {
    expect(doesHere(ix, prod("api.stripe.com"))).toBe("Called by InvoiceProcessor.");
  });

  it("says which alarms tell a topic, which is what it is there for", () => {
    const topic = (told_by_alarms: string[]) => ({ ...snap.nodes[0], id: "t", kind: { type: "sns_topic" }, name: "alerts", attrs: { told_by_alarms } });
    const said = (a: string[]) => doesHere(buildIndex({ ...snap, nodes: [topic(a)], edges: [] } as unknown as Snapshot), "t");
    expect(said(["api-5xx"])).toBe("Told by the alarm api-5xx.");
    expect(said(["api-5xx", "cpu", "errors", "latency"])).toBe("Told by 4 alarms.");
  });

  it("says nothing for a component nothing is known to talk to", () => {
    expect(doesHere(ix, "nope")).toBeNull();
  });
});

describe("what a component is set up with", () => {
  it("names the secrets it reads and the keys that encrypt it", () => {
    const api = setupOf(ix, prod("checkout-api"));
    expect(api.secrets.map((n) => n.name)).toEqual(["checkout/prod/db-credentials"]);
    expect(setupOf(ix, prod("checkout-orders-db")).keys.map((n) => n.name)).toEqual(["data-key"]);
  });
});

describe("a component known only from IAM", () => {
  it("says its sentence comes from what its role allows", () => {
    // The connections weren't seen; the component may well be busy (it runs 1.1k times a day).
    expect(doesHere(ix, prod("reports-worker"))).toMatch(/This is what IAM allows; none of it was seen in traffic\.$/);
  });

  it("is marked as allowed by IAM where a sentence also says what is configured", () => {
    expect(doesHere(ix, prod("reports-jobs"))).toContain("reports-worker (allowed by IAM)");
    expect(doesHere(ix, prod("reports-jobs"))).not.toContain("reports-jobs-dlq (allowed");
  });
});

describe("a component of another environment in what it does", () => {
  it("says which environment, as its connections and the list do", () => {
    const generator = snap.nodes.find((n) => n.name === "report-generator")!.id;
    const db = prod("checkout-orders-db");
    const declared = snap.edges.map((e) =>
      e.from === generator && e.to === db ? { ...e, evidence: [{ kind: "declared", source: "env:REPORTS_DB", detail: null, seen_at: null }] } : e,
    );
    const seen = buildIndex({ ...snap, edges: declared } as Snapshot);
    expect(doesHere(seen, generator)).toContain("checkout-orders-db (prod)");
    expect(doesHere(seen, db)).toContain("report-generator (dev)");
  });
});
