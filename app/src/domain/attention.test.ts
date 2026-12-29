import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import { alreadyTold, foldRepeats, foldsGoodToKnow, type AttentionItem, actNow, actNowText, attentionOf, insightsOn, namedLine, subjectOf, attentionTone, buildIndex, byUrgency, findingSaid, flowItems, flowMarks, insightsOf, limitUrgency, listSays, notToldByFlow, overTitle, saysUnused, type Finding, type Snapshot } from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const ins = insightsOf(snap);
const titles = (env: string | null, app: string | null = null) => attentionOf(ix, ins, snap.findings ?? [], { env, app }).items.map((i) => i.title);

describe("what needs attention", () => {
  it("names only what runs in the environment shown, and access into it from another", () => {
    const prod = titles("prod");
    expect(prod.some((t) => t.includes("-dev"))).toBe(false);
    // report-generator, in dev, may read prod's checkout-orders-db: prod is where that hurts.
    expect(prod).toContain("Can access another environment");
    expect(titles(null)).toContain("Can access another environment");
  });

  it("folds what is good to know under what is more urgent, and shows it when it is all there is", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    expect(foldsGoodToKnow(items)).toBe(true);
    expect(foldsGoodToKnow(items.filter((x) => x.priority === "low"))).toBe(false);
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
      "checkout-orders-db reaches its limit first",
      "reports-worker reaches its limit first",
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
    expect(billing).not.toContain("checkout-orders-db reaches its limit first");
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
    expect(attentionTone({ items: planned })).toBe("warning");
    expect(attentionTone({ items: [] })).toBeNull();
  });

  it("lists the same items, in the same order, as the tray counts", () => {
    const all = attentionOf(ix, ins, snap.findings ?? [], { env: null, app: null }).items;
    const status = snap.status!;
    expect(all.map((x) => x.priority)).toEqual(status.items.map((x) => x.priority));
    // Each opens the same thing from either.
    expect(all.map((x) => ("flow" in x.open ? x.open.flow : x.open.node))).toEqual(status.items.map((x) => ("id" in x.open ? x.open.id : x.open.type)));
    expect(new Set(all.map((x) => x.key)).size).toBe(all.length);
    expect(all.filter((x) => x.priority === "high")).toHaveLength(status.counts.act_now);
    expect(all.filter((x) => x.priority === "medium")).toHaveLength(status.counts.plan_for_it);
  });

  it("tells apart two metrics of one component", () => {
    const node = snap.nodes.find((n) => n.name === "search-indexer")!.id;
    const metric = (title: string): Finding => ({ node, rule: "metric_alert", severity: "medium", title, detail: "12 today." });
    const items = attentionOf(ix, { ...ins, insights: [] }, [metric("Errors in the last 24 hours"), metric("Throttles in the last 24 hours")], { env: null, app: null }).items;
    expect(new Set(items.map((x) => x.key)).size).toBe(2);
  });

  it("keeps an alarm that only something less urgent is about", () => {
    const quiet = snap.nodes.find((n) => n.name === "search-indexer")!;
    const alarm: Finding = { node: quiet.id, rule: "alarm", severity: "high", title: "Alarm firing", detail: "" };
    const about = (priority: "high" | "low") => ({ ...ins, insights: [{ ...ins.insights[0], flow: null, priority, nodes: [quiet.id] }] });
    const titles = (priority: "high" | "low") => attentionOf(ix, about(priority), [alarm], { env: null, app: null }).items.map((x) => x.title);
    expect(titles("low")).toContain("Alarm firing");
    expect(titles("high")).not.toContain("Alarm firing");
  });

  it("says a metric once, not as a title and again under it", () => {
    const f: Finding = { node: "x", rule: "metric_alert", severity: "medium", title: "Errors in the last 24 hours", detail: "7 errors in the last 24 hours." };
    expect(findingSaid(f)).toEqual({ title: "7 errors in the last 24 hours", detail: "" });
    const other: Finding = { ...f, rule: "single_az", title: "Single availability zone", detail: "A zone outage takes this database down." };
    expect(findingSaid(other)).toEqual({ title: other.title, detail: other.detail });
  });

  it("puts what is most urgent first and keeps the rest in order", () => {
    const xs = [["a", "low"], ["b", "high"], ["c", "medium"], ["d", "high"]] as const;
    expect(byUrgency([...xs], (x) => x[1]).map((x) => x[0])).toEqual(["b", "d", "c", "a"]);
  });

  it("knows which findings already say why a component looks unused", () => {
    const of = (rule: string) => (snap.findings ?? []).find((f) => f.rule === rule)!;
    expect(saysUnused(of("full_access_role"))).toBe(true);
    // It says to delete it, not why it looks unused.
    expect(saysUnused(of("deprecated_runtime"))).toBe(false);
  });
});

describe("what the list says under a title", () => {
  const item = (more: Partial<AttentionItem>) => ({ priority: "high", detail: "7 errors a day. Most common: pool exhausted.", action: null, ...more }) as AttentionItem;

  it("is what to do, when something to act on now knows it; its panel says why", () => {
    expect(listSays(item({ action: "Check its connection pool." }))).toBe("Check its connection pool.");
  });

  it("is why, when nobody knows what to do yet or the reason already says it", () => {
    expect(listSays(item({}))).toBe("7 errors a day. Most common: pool exhausted.");
    expect(listSays(item({ detail: "" }))).toBeNull();
  });

  it("is nothing for what can wait: its title is enough to pick it", () => {
    expect(listSays(item({ priority: "medium", action: "Add a queue." }))).toBeNull();
    expect(listSays(item({ priority: "low" }))).toBeNull();
  });

  it("tells the demo's most urgent errors what to check, in one sentence", () => {
    const urgent = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items.filter((x) => x.priority === "high");
    expect(urgent.slice(0, 2).map(listSays)).toEqual([
      "Check the size of its connection pool, that every connection is released, and how many the database accepts.",
      "Check whether what it calls answers in time, and retry a slow answer instead of failing.",
    ]);
  });
});

describe("the same thing said of many components", () => {
  const said = (rule: string, id: string, more: Partial<AttentionItem> = {}): AttentionItem => ({ key: `${rule}:${id}`, changeKey: `${rule}:${id}`, priority: "medium", title: `${id} has no dead-letter queue`, detail: "", action: null, about: id, fresh: false, nodes: [id], changed: [], open: { node: id }, ...more });
  const shape = (items: AttentionItem[]) => foldRepeats(items).map((r) => [r.item.about, ...r.more.map((x) => x.about)]);

  it("is said once, with the rest folded under it, where the first was", () => {
    const queues = ["a", "b", "c", "d"].map((id) => said("missing_dlq", id));
    expect(shape([queues[0], said("runtime", "fn"), ...queues.slice(1)])).toEqual([["a", "b", "c", "d"], ["fn"]]);
  });

  it("tells one metric from another: throttles, 5xx and CPU are not one thing", () => {
    const alert = (id: string, metric: string) => said("metric_alert", id, { changeKey: `metric_alert:arn:aws:x:${id}:${metric} in the last 24 hours` });
    const mixed = [alert("a", "Throttles"), alert("b", "5xx"), alert("c", "CPU"), alert("d", "Messages waiting")];
    expect(shape(mixed)).toHaveLength(4);
    expect(shape(["a", "b", "c", "d"].map((id) => alert(id, "Throttles")))).toEqual([["a", "b", "c", "d"]]);
  });

  it("is listed whole when it is few, to act on now, or new since the last scan", () => {
    const of = (more: Partial<AttentionItem>) => ["a", "b", "c", "d"].map((id) => said("missing_dlq", id, more));
    expect(shape(of({}).slice(0, 3))).toEqual([["a"], ["b"], ["c"]]);
    expect(shape(of({ priority: "high" }))).toHaveLength(4);
    const [a, b, c, d] = of({});
    expect(shape([a, b, c, d, said("missing_dlq", "e", { fresh: true })])).toEqual([["a", "b", "c", "d"], ["e"]]);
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
    expect(of("Files uploaded to reports-uploads")).toEqual({ tone: "warning", said: "reports-worker reaches its limit first" });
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

  it("doesn't repeat, on a component errors show at, the metric that says so", () => {
    const alb = prod("checkout-alb");
    const f = (rule: string): Finding => ({ node: alb, rule, severity: "medium", title: "x", detail: "12 5xx from targets." });
    const here = items.filter((x) => x.nodes.includes(alb));
    expect(alreadyTold(f("metric_alert"), here)).toBe(true);
    expect(alreadyTold(f("public_bucket"), here)).toBe(false);
    // A finding of its own in the list doesn't explain itself.
    expect(alreadyTold(f("metric_alert"), here.filter((x) => x.key.startsWith("finding:")))).toBe(false);
  });

  it("marks what wasn't there in the scan before", () => {
    const said = (title: string) => attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items.find((x) => x.title === title)?.fresh;
    expect(said("Errors start at checkout-api")).toBe(true);
    expect(said("checkout-orders-db reaches its limit first")).toBe(false);
  });

  it("is found among the changes by the key they give it, so neither is said twice", () => {
    const listed = new Set(attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items.map((x) => x.changeKey));
    const needs = snap.changes!.rows.filter((r) => r.tag === "attention");
    expect(needs.length).toBeGreaterThan(0);
    expect(needs.every((r) => listed.has(r.key!))).toBe(true);
  });

  it("brings beside an item the settings that changed on what it is about", () => {
    const { items } = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null });
    const changed = (title: string) => items.find((x) => x.title === title)!.changed.map((r) => r.text);
    expect(changed("checkout-order-events can be processed twice")).toEqual(["InvoiceProcessor: Timeout (s) 5 → 60"]);
    expect(changed("Errors start at checkout-api")).toEqual([]);
    // A secret in plain text isn't there because of a timeout.
    expect(changed("Secret stored as plain text")).toEqual([]);
  });

  it("opens the component that reaches its limit, whose panel says what to do", () => {
    const { items } = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null });
    const limit = items.find((x) => x.title === "reports-worker reaches its limit first")!;
    expect("node" in limit.open && limit.open.node).toBe(prod("reports-worker"));
  });

  it("marks a finding as new only on the component it is new on, not on its twin of another environment", () => {
    const [here, there] = ["prod", "dev"].map((env) => snap.nodes.find((n) => n.name === "checkout-api" && n.env?.value === env)!.id);
    const twin = (node: string) => ({ node, rule: "public_bucket", severity: "high", title: "Open to anyone", detail: "" }) as Finding;
    const both = { ...snap, changes: { ...snap.changes!, findings_new: ["checkout-api: Open to anyone"], new_keys: [`public_bucket:${there}`] } };
    const { items } = attentionOf(buildIndex(both), ins, [twin(here), twin(there)], { env: null, app: null });
    expect(items.filter((x) => x.title === "Open to anyone").map((x) => [x.nodes[0], x.fresh])).toEqual([[here, false], [there, true]]);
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
    const cross = (env: string | null) => attentionOf(ix, ins, snap.findings ?? [], { env, app: null }).items.find((x) => x.key.endsWith(":cross_env_access"));
    const generator = snap.nodes.find((n) => n.name === "report-generator")!.id;
    const db = snap.nodes.find((n) => n.name === "checkout-orders-db" && n.env?.value === "prod")!.id;
    expect(cross("dev")?.about).toBe("report-generator");
    expect(cross("prod")?.about).toBe("report-generator (dev)");
    expect(cross("prod")?.priority).toBe("high");
    expect(cross("prod")?.nodes).toEqual([db]);
    expect(cross("prod")?.open).toEqual({ node: generator });
    // With every environment on the diagram, both ends are marked.
    expect(cross(null)?.nodes).toEqual([generator, db]);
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
  it("says across the account for what reaches its limit first across it, in an app's list too, as a flow's says the flow", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    const over = (title: string) => overTitle(items.find((x) => x.title === title)!);
    expect(over("checkout-orders-db reaches its limit first")).toBe("Across the account");
    const checkout = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: "checkout" }).items;
    expect(overTitle(checkout.find((x) => x.title === "checkout-orders-db reaches its limit first")!)).toBe("Across the account");
    expect(over("reports-worker reaches its limit first")).toBe("Files uploaded to reports-uploads");
  });
});

describe("what to act on now, in a line over the diagram", () => {
  const now = (env: string) => actNow(attentionOf(ix, ins, snap.findings ?? [], { env, app: null }));

  it("names the first item: the list has the rest", () => {
    expect(now("prod")?.title).toBe("Errors start at checkout-api");
  });

  it("says each item once, its subject first unless the title names it, without changing names", () => {
    const item = (about: string, title: string) => ({ key: title, priority: "high", title, changeKey: "", about, fresh: false, detail: "", action: "", nodes: [], changed: [], open: { node: "x" } }) as Parameters<typeof actNowText>[0];
    expect(actNowText(item("InvoiceProcessor", "InvoiceProcessor reaches its limit first"))).toBe("InvoiceProcessor reaches its limit first");
    expect(actNowText(item("ci-deploy-2023", "Role with full access to everything"))).toBe("ci-deploy-2023: Role with full access to everything");
  });

  it("is empty when nothing is to act on now", () => {
    expect(actNow({ items: [] })).toBeUndefined();
  });
});

describe("how urgent a limit is", () => {
  it("is what the list says of it, and nothing where the list says nothing", () => {
    const db = snap.nodes.find((n) => n.name === "checkout-orders-db")!.id;
    expect(limitUrgency(ins, db)).toBe("medium");
    // A development copy close to its limit is no item of the list, so nothing marks it.
    const dev = snap.nodes.find((n) => n.name === "checkout-orders-db-dev")!.id;
    expect(limitUrgency(ins, dev)).toBeNull();
  });
});
