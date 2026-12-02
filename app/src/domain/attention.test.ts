import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import { attentionOf, attentionTone, buildIndex, insightsOf, type Snapshot } from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const ins = insightsOf(snap);
const titles = (env: string | null, app: string | null = null) => attentionOf(ix, ins, snap.findings ?? [], { env, app }).items.map((i) => i.title);

describe("what needs attention", () => {
  it("names only what runs in the environment shown", () => {
    const prod = titles("prod");
    expect(prod).not.toContain("checkout-orders-db-dev is on 2 flows");
    expect(prod).not.toContain("Can access another environment");
    expect(titles(null)).toContain("Can access another environment");
  });

  it("brings findings in next to the insights, most urgent first", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    expect(items.map((i) => i.title)).toContain("Secret stored as plain text");
    const order = { high: 0, medium: 1, low: 2 };
    expect(items.map((i) => order[i.priority])).toEqual([...items.map((i) => order[i.priority])].sort((a, b) => a - b));
    expect(items.filter((i) => i.priority === "high").map((i) => i.title)).toEqual([
      "Errors start at InvoiceProcessor",
      "checkout-orders-db saturates first",
      "Secret stored as plain text",
    ]);
  });

  it("doesn't repeat an alarm on a component an insight already explains", () => {
    expect(titles("prod")).not.toContain("Alarm firing");
    expect(titles("prod")).toContain("5xx from targets in the last 24 hours");
  });

  it("keeps to the app shown", () => {
    const billing = titles("prod", "billing");
    expect(billing).toContain("Errors start at InvoiceProcessor");
    expect(billing).toContain("Secret stored as plain text");
    expect(billing).not.toContain("checkout-orders-db saturates first");
  });

  it("opens a flow for an insight about one, and the component otherwise", () => {
    const items = attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).items;
    expect(items.find((i) => i.title === "Errors start at InvoiceProcessor")!.open).toHaveProperty("flow");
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
    expect(tone("reporting")).toBe("warning");
    expect(attentionTone({ items: [], cleanup: { count: 0, monthly: 0 } })).toBeNull();
  });

  it("counts what is probably not needed in the environment shown", () => {
    expect(attentionOf(ix, ins, snap.findings ?? [], { env: "prod", app: null }).cleanup.count).toBe(4);
    expect(attentionOf(ix, ins, snap.findings ?? [], { env: null, app: null }).cleanup.count).toBe(5);
  });
});
