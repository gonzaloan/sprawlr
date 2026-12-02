import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import {
  buildIndex,
  displayName,
  envChoices,
  envName,
  envs,
  evidenceSource,
  fmtX,
  hopVerb,
  nameList,
  permissionOnly,
  shown,
  type Snapshot,
} from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const byName = (name: string) => snap.nodes.find((n) => n.name === name)!;

describe("vocabulary", () => {
  it("strips CloudFormation suffixes from names", () => {
    expect(displayName(byName("BillingStack-prod-InvoiceProcessor9F3A21-XK2"))).toBe("InvoiceProcessor");
    expect(displayName(byName("checkout-api"))).toBe("checkout-api");
  });
});

describe("format", () => {
  it("rounds headroom down, the safe reading", () => {
    expect(fmtX(1.259)).toBe("1.25×");
    expect(fmtX(2.99)).toBe("2.9×");
  });
});

describe("graph", () => {
  it("knows resources mapped only from IAM", () => {
    const worker = byName("reports-worker");
    expect(ix.iamMapped.has(worker.id)).toBe(true);
    expect(ix.iamMapped.has(byName("checkout-api").id)).toBe(false);
  });

  it("offers environments to switch between only when an app runs in more than one", () => {
    expect(envChoices(ix)).toEqual(["prod", "dev"]);
    const devOutsideApps = snap.nodes.map((n) => (n.app && n.env && envName(n.env.value) === "dev" ? { ...n, env: null } : n));
    const apart = buildIndex({ ...snap, nodes: devOutsideApps });
    expect(envs(apart)).toEqual(["prod", "dev"]);
    expect(envChoices(apart)).toEqual([]);
    const loneTest = snap.nodes.map((n) => (!n.app && !n.env && n.kind.type === "iam_role" ? { ...n, env: { value: "test", method: "naming", confidence: 0.7 } } : n));
    expect(envChoices(buildIndex({ ...snap, nodes: loneTest } as Snapshot))).toEqual(["prod", "dev"]);
  });

  it("hides permission-only connections unless asked, except for IAM-mapped resources", () => {
    const invoice = byName("BillingStack-prod-InvoiceProcessor9F3A21-XK2");
    const iamOnly = (ix.out.get(invoice.id) ?? []).find(permissionOnly)!;
    expect(shown(ix, iamOnly, false)).toBe(false);
    expect(shown(ix, iamOnly, true)).toBe(true);
    const worker = byName("reports-worker");
    const fromWorker = (ix.out.get(worker.id) ?? []).find(permissionOnly)!;
    expect(shown(ix, fromWorker, false)).toBe(true);
  });
});

describe("views", () => {
  it("reads queue-to-consumer hops as delivery", () => {
    expect(hopVerb({ kind: "reads", mode: "async" })).toBe("delivers to");
    expect(hopVerb({ kind: "reads", mode: "sync" })).toBe("reads");
  });

});

describe("nameList", () => {
  it("joins names the way a sentence would", () => {
    expect(nameList([])).toBe("");
    expect(nameList(["a"])).toBe("a");
    expect(nameList(["a", "b"])).toBe("a and b");
    expect(nameList(["a", "b", "c"])).toBe("a, b and c");
  });
});

describe("where evidence comes from, in words", () => {
  it("names the AWS source a person would look in", () => {
    expect(evidenceSource("elb:target_group")).toBe("Load balancer target group");
    expect(evidenceSource("vpc_flow_logs")).toBe("VPC Flow Logs");
    expect(evidenceSource("xray")).toBe("X-Ray traces");
    expect(evidenceSource("env:DB_HOST")).toBe("Environment variable DB_HOST");
    expect(evidenceSource("iam:role/billing-invoice-role")).toBe("IAM role billing-invoice-role");
    expect(evidenceSource("something:new")).toBe("something:new");
  });
});
