import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import {
  apps,
  buildIndex,
  displayName,
  drawnInAnother,
  envChoices,
  firstEnv,
  flowLabel,
  envName,
  envs,
  evidenceSource,
  fmtX,
  fmtValue,
  nameParts,
  hopVerb,
  nameList,
  permissionOnly,
  runsSaid,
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

  it("says hundreds of milliseconds whole, as the attention list does", () => {
    expect(fmtValue(107.5, "ms")).toBe("108 ms");
    expect(fmtValue(12.5, "ms")).toBe("12.5 ms");
  });

  it("says a far-off limit without false precision", () => {
    expect(fmtX(14.7)).toBe("14×");
    expect(fmtX(1410.6)).toBe("more than 100×");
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

  it("lists a flow without its environment's suffix when that environment is shown", () => {
    const dev = { name: "report-generator runs (dev)", env: "dev" };
    expect(flowLabel(dev, "dev")).toBe("report-generator runs");
    expect(flowLabel(dev, null)).toBe("report-generator runs (dev)");
    expect(flowLabel({ name: "MonthlyClose runs", env: "prod" }, "prod")).toBe("MonthlyClose runs");
  });

  it("opens on prod, or the first environment there is: never every environment at once", () => {
    expect(firstEnv(["dev", "prod"])).toBe("prod");
    expect(firstEnv(["staging", "dev"])).toBe("staging");
    expect(firstEnv([])).toBeNull();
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

describe("a component not on the diagram of one environment", () => {
  it("is drawn in another when it runs there and is drawn at all", () => {
    expect(drawnInAnother(byName("checkout-orders-db-dev"), "prod")).toBe(true);
    expect(drawnInAnother(byName("nat-legacy-dev"), "prod")).toBe(true);
  });

  it("isn't when it runs in this one, or is never drawn: a subnet, a key", () => {
    expect(drawnInAnother(byName("checkout-orders-db"), "prod")).toBe(false);
    expect(drawnInAnother(byName("dev-private-a"), "prod")).toBe(false);
    expect(drawnInAnother(byName("data-key"), "dev")).toBe(false);
    expect(drawnInAnother(byName("checkout-orders-db-dev"), null)).toBe(false);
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

describe("where a name may wrap", () => {
  it("breaks between words, never inside one", () => {
    expect(nameParts("InvoiceProcessor")).toEqual(["Invoice", "Processor"]);
    expect(nameParts("hooks.slack.com")).toEqual(["hooks.", "slack.", "com"]);
    expect(nameParts("checkout-orders-db")).toEqual(["checkout-orders-db"]);
    expect(nameParts("reports_jobs/dlq")).toEqual(["reports_", "jobs/", "dlq"]);
  });
});

describe("how often a flow runs", () => {
  it("is a rate for what callers or events start", () => {
    expect(runsSaid({ trigger: "internet", runs_24h: 43200 })).toBe("43k/day");
    expect(runsSaid({ trigger: "event", runs_24h: 1080 })).toBe("1.1k/day");
  });

  it("is the last 24 hours for what starts itself: a schedule may run once a month", () => {
    expect(runsSaid({ trigger: "self_started", runs_24h: 1 })).toBe("1 in the last 24 h");
  });

  it("is nothing when it isn't measured", () => {
    expect(runsSaid({ trigger: "self_started", runs_24h: null })).toBeNull();
  });
});

describe("an app", () => {
  it("counts the components the diagram draws, not the roles, keys and secrets they are set up with", () => {
    const billing = apps(buildIndex(demo as unknown as Snapshot), "prod", []).find((a) => a.name === "billing")!;
    expect(billing.count).toBe(5);
  });
});
