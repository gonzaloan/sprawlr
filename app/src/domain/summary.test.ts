import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import { buildIndex, displayName, doesHere, setupOf, type Snapshot } from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const prod = (name: string) => snap.nodes.find((n) => (n.name === name || displayName(n) === name) && (!n.env || n.env.value === "prod"))!.id;

describe("what a component does here", () => {
  it("says what it sits behind and what it does, in that order", () => {
    const s = doesHere(ix, prod("checkout-api"))!;
    expect(s.startsWith("Behind checkout-alb.")).toBe(true);
    expect(s).toContain("Writes checkout-orders-db.");
    expect(s).toContain("Publishes to checkout-notifications and 2 more.");
  });

  it("reads a consumer as taking work from its queue", () => {
    const s = doesHere(ix, prod("InvoiceProcessor"))!;
    expect(s).toContain("Takes work from checkout-order-events.");
    expect(s).toContain("Calls api.stripe.com.");
    expect(s).toContain("Writes InvoicesTable.");
  });

  it("leaves out what only IAM allows, unless IAM is all sprawlr knows", () => {
    expect(doesHere(ix, prod("InvoiceProcessor"))).not.toContain("platform-events");
    expect(doesHere(ix, prod("reports-worker"))).toContain("Takes work from reports-jobs.");
  });

  it("reads a queue as getting messages and delivering them", () => {
    expect(doesHere(ix, prod("checkout-order-events"))).toBe("Gets messages from checkout-api. Delivers to InvoiceProcessor.");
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
    expect(doesHere(ix, prod("reports-worker"))).toMatch(/Allowed by its role, not seen in use\.$/);
  });

  it("is marked as allowed by IAM where a sentence also says what is configured", () => {
    expect(doesHere(ix, prod("reports-jobs"))).toContain("reports-worker (allowed by IAM)");
    expect(doesHere(ix, prod("reports-jobs"))).not.toContain("reports-jobs-dlq (allowed");
  });
});
