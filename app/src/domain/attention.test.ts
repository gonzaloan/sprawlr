import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import { actNow, actNowText, attentionHeading, attentionOf, insightsOn, namedLine, subjectOf, attentionTone, buildIndex, flowItems, flowMarks, insightsOf, notToldByFlow, overTitle, type Snapshot } from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const ins = insightsOf(snap);
const titles = (env: string | null, app: string | null = null) => attentionOf(ix, ins, snap.findings ?? [], { env, app }).items.map((i) => i.title);

describe("what needs attention", () => {
  it("names only what runs in the environment shown, and access into it from another", () => {
    const prod = titles("prod");
    expect(prod).not.toContain("checkout-orders-db-dev is on 2 flows");
    // report-generator, in dev, may read prod's checkout-orders-db: prod is where that hurts.
    expect(prod).toContain("Can access another environment");
    expect(titles(null)).toContain("Can access another environment");
  });

  it("brings findings in next to the insights, most urgent first", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    expect(items.map((i) => i.title)).toContain("Secret stored as plain text");
    const order = { high: 0, medium: 1, low: 2 };
    expect(items.map((i) => order[i.priority])).toEqual([...items.map((i) => order[i.priority])].sort((a, b) => a - b));
    // What checkout's callers see comes first; InvoiceProcessor's failures happen in the background.
    // Limits 1.25× and 1.47× away are to plan for: red is for what hurts today.
    expect(items.filter((i) => i.priority === "high").map((i) => i.title)).toEqual([
      "Errors start at checkout-api",
      "In the background, errors start at InvoiceProcessor",
      "Role with full access to everything",
      "Secret stored as plain text",
      "Can access another environment",
    ]);
    expect(items.filter((i) => i.priority === "medium").map((i) => i.title).slice(0, 2)).toEqual([
      "checkout-orders-db saturates first",
      "reports-worker saturates first",
    ]);
  });

  it("says an account-wide risk in every environment: a role that may do anything", () => {
    expect(titles("prod")).toContain("Role with full access to everything");
    expect(titles("dev")).toContain("Role with full access to everything");
  });

  it("doesn't repeat an alarm on a component an insight already explains", () => {
    expect(titles("prod")).not.toContain("Alarm firing");
    // checkout-alb's 5xx are what the caller sees of checkout-api's errors: said once, by that item.
    expect(titles("prod")).not.toContain("5xx from targets in the last 24 hours");
  });

  it("keeps to the app shown", () => {
    const billing = titles("prod", "billing");
    expect(billing).toContain("In the background, errors start at InvoiceProcessor");
    expect(billing).toContain("Secret stored as plain text");
    expect(billing).not.toContain("checkout-orders-db saturates first");
  });

  it("opens a flow for an insight about one, and the component otherwise", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    const origin = items.find((i) => i.title === "Errors start at checkout-api")!;
    expect(origin.open, "lands on where the errors start, with its logs, inside the flow").toEqual({ flow: expect.any(String), node: origin.nodes[0] });
    expect(ix.byId.get(origin.nodes[0])?.name).toBe("checkout-api");
    expect(items.find((i) => i.title === "Secret stored as plain text")!.open).toHaveProperty("node");
  });

  it("names the components each item is about, to light them on the diagram", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    const secret = items.find((i) => i.title === "Secret stored as plain text")!;
    expect(secret.nodes.map((id) => ix.byId.get(id)!.name)).toEqual(["BillingStack-prod-InvoiceProcessor9F3A21-XK2"]);
  });

  it("marks an app the way its components are marked: red to act on now, amber to plan for", () => {
    const tone = (app: string) => attentionTone(attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app }));
    expect(tone("checkout")).toBe("alarm");
    // reports-worker's limit is to plan for.
    expect(tone("reporting")).toBe("warning");
    const planned = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items.filter((x) => x.priority === "medium");
    expect(attentionTone({ items: planned, cleanup: { count: 0, monthly: 0 } })).toBe("warning");
    expect(attentionTone({ items: [], cleanup: { count: 0, monthly: 0 } })).toBeNull();
  });

  it("counts what is probably not needed in the environment shown", () => {
    expect(attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).cleanup.count).toBe(4);
    expect(attentionOf(ix, ins, snap.findings ?? [], { env: null, app: null }).cleanup.count).toBe(5);
  });
});

describe("an item's heading", () => {
  it("names what it is about only when its title doesn't already", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    const named = items.find((x) => x.title === "checkout-order-events can be processed twice")!;
    expect(overTitle(named)).toBeNull();
    const other = items.find((x) => !x.title.includes(x.about))!;
    expect(overTitle(other)).toBe(other.about);
  });
});

describe("a flow in the list of flows", () => {
  const prod = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null });
  const marks = flowMarks(ins.flows, prod);
  const of = (name: string) => marks.get(ins.flows.find((f) => f.name === name)!.id);

  it("is marked as the most urgent item about how it runs, so the list and the flows agree", () => {
    expect(of("Web requests to checkout")?.tone).toBe("alarm");
    // No errors, but the first to reach its limit: the list says plan for it, and so does the flow.
    expect(of("Files uploaded to reports-uploads")).toEqual({ tone: "warning", said: "reports-worker saturates first" });
  });

  it("says what by the items' titles", () => {
    expect(of("Web requests to checkout")?.said).toBe("Errors start at checkout-api; In the background, errors start at InvoiceProcessor");
  });

  it("isn't marked for what another flow's item says, nor for how a component is set up", () => {
    // InvoiceProcessor's errors come with checkout's requests; its plain-text secret is its own;
    // checkout-order-events, which InvoiceProcessor reads, isn't on MonthlyClose's path; and a
    // table in several zones being on two flows is good to know, not to plan for.
    expect(of("MonthlyClose runs")).toBeUndefined();
    expect(of("API calls to search")).toBeUndefined();
  });

  it("has its panel say what else the list says of it, beyond its errors and its first limit", () => {
    const also = (name: string) => flowItems(ins.flows.find((f) => f.name === name)!, prod).filter(notToldByFlow).map((x) => x.title);
    // Being on two flows, in several zones, is only good to know: it stays in the list.
    expect(also("MonthlyClose runs")).toEqual([]);
    expect(also("Web requests to checkout")).not.toContain("Errors start at checkout-api");
    expect(also("Web requests to checkout")).toContain("checkout-order-events has no dead-letter queue");
  });
});

describe("the heading over what a component's panel says of it", () => {
  it("is Needs attention only when something in it is to act on or plan for", () => {
    expect(attentionHeading(["low", "medium"])).toBe("Needs attention");
    expect(attentionHeading(["low"])).toBe("Good to know");
    expect(attentionHeading([])).toBe("Good to know");
  });
});

describe("what the list says of a component, in its panel", () => {
  const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
  const prod = (name: string) => snap.nodes.find((n) => n.name === name && (!n.env || n.env.value === "prod"))!.id;

  it("is said in full on the component it is about, and as one line pointing there on another it names", () => {
    const origin = "Errors start at checkout-api";
    expect(insightsOn(items, prod("checkout-api")).own.map((x) => x.title)).toContain(origin);
    const alb = insightsOn(items, prod("checkout-alb"));
    expect(alb.own.map((x) => x.title)).not.toContain(origin);
    expect(alb.named.map((x) => x.title)).toContain(origin);
    expect(alb.named.find((x) => x.title === origin)!.nodes[0]).toBe(prod("checkout-api"));
  });

  it("names, on what it reaches, access from another environment, as one line opening where it comes from", () => {
    const db = insightsOn(items, prod("checkout-orders-db"));
    const cross = db.named.find((x) => x.key.endsWith(":cross_env_access"))!;
    expect(namedLine(cross)).toBe("report-generator (dev): Can access another environment");
    expect(subjectOf(cross)).toBe(snap.nodes.find((n) => n.name === "report-generator")!.id);
    // What is about the component itself is its panel's own: not said twice.
    expect(insightsOn(items, prod("checkout-api")).named.every((x) => subjectOf(x) !== prod("checkout-api"))).toBe(true);
  });
});

describe("access across environments", () => {
  it("is said in the environment reached too, naming where it comes from", () => {
    const cross = (env: string) => attentionOf(ix, ins, snap.findings ?? [], { env, app: null }).items.find((x) => x.key.endsWith(":cross_env_access"));
    const generator = snap.nodes.find((n) => n.name === "report-generator")!.id;
    const db = snap.nodes.find((n) => n.name === "checkout-orders-db" && n.env?.value === "prod")!.id;
    expect(cross("dev")?.about).toBe("report-generator");
    expect(cross("prod")?.about).toBe("report-generator (dev)");
    expect(cross("prod")?.priority).toBe("high");
    expect(cross("prod")?.nodes).toEqual([db]);
    expect(cross("prod")?.open).toEqual({ node: generator });
  });

  it("lights only what IAM alone lets it reach, as the rule counts, not what its configuration calls", () => {
    const generator = snap.nodes.find((n) => n.name === "report-generator")!.id;
    const api = snap.nodes.find((n) => n.name === "checkout-api" && n.env?.value === "prod")!.id;
    const db = snap.nodes.find((n) => n.name === "checkout-orders-db" && n.env?.value === "prod")!.id;
    const called = { from: generator, to: api, kind: "invokes", evidence: [{ kind: "declared", source: "env:API_URL", detail: null, seen_at: null }] };
    const withCall = { ...snap, edges: [...snap.edges, called] } as Snapshot;
    const item = attentionOf(buildIndex(withCall), ins, snap.findings ?? [], { env: "prod", app: null }).items.find((x) => x.key.endsWith(":cross_env_access"));
    expect(item?.nodes).toEqual([db]);
  });
});

describe("what an item is about, over its title", () => {
  it("says across the account for what saturates first across it, in an app's list too, as a flow's says the flow", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    const over = (title: string) => overTitle(items.find((x) => x.title === title)!);
    expect(over("checkout-orders-db saturates first")).toBe("Across the account");
    const checkout = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: "checkout" }).items;
    expect(overTitle(checkout.find((x) => x.title === "checkout-orders-db saturates first")!)).toBe("Across the account");
    expect(over("reports-worker saturates first")).toBe("Files uploaded to reports-uploads");
  });
});

describe("what to act on now, in a line over the diagram", () => {
  const now = (env: string) => actNow(attentionOf(ix, ins, snap.findings ?? [], { env, app: null }));

  it("names the first items about different things, and counts the rest", () => {
    const prod = now("prod");
    expect(prod.first.map((x) => x.about)).toEqual(["Web requests to checkout", "ci-deploy-2023"]);
    expect(prod.more).toBe(3);
  });

  it("says each item once, its subject first unless the title names it, without changing names", () => {
    const item = (about: string, title: string) => ({ key: title, priority: "high", title, about, detail: "", action: "", nodes: [], open: { node: "x" } }) as Parameters<typeof actNowText>[0];
    expect(actNowText(item("InvoiceProcessor", "InvoiceProcessor saturates first"))).toBe("InvoiceProcessor saturates first");
    expect(actNowText(item("ci-deploy-2023", "Role with full access to everything"))).toBe("ci-deploy-2023: Role with full access to everything");
  });

  it("is empty when nothing is to act on now", () => {
    expect(actNow({ items: [], cleanup: { count: 0, monthly: 0 } })).toEqual({ first: [], more: 0 });
  });
});
