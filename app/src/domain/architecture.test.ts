import { describe, expect, it } from "vitest";
import demo from "../demo/demo-snapshot.json";
import {
  appView,
  architectureOf,
  buildIndex,
  displayName,
  everythingView,
  subnetReading,
  subnetTier,
  tierReading,
  whereItRuns,
  zonesOf,
  type ArchNode,
  type Architecture,
  type Snapshot,
  type VpcPlan,
} from ".";

const snap = demo as unknown as Snapshot;
const ix = buildIndex(snap);
const byName = (name: string) => snap.nodes.find((n) => n.name === name || displayName(n) === name)!;
const names = (items: { node?: ArchNode }[]) => items.map((i) => (i.node ? displayName(i.node) : "?"));
const vpc = (a: Architecture, name: string): VpcPlan => a.regions.flatMap((r) => r.vpcs).find((v) => v.vpc.name === name)!;
const placed = (v: VpcPlan, name: string) => v.tiers.flatMap((t) => t.placed.map((p) => ({ ...p, tier: t.kind }))).find((p) => p.item.node && displayName(p.item.node) === name);

const subnet = (name: string, attrs: Record<string, unknown>): ArchNode => ({
  id: `arn:aws:ec2:us-east-1:1:subnet/${name}`,
  kind: { type: "subnet" },
  name,
  account: "1",
  region: "us-east-1",
  parent: null,
  aliases: [],
  app: null,
  env: null,
  tags: {},
  attrs,
  health: "unknown",
});

describe("where things run", () => {
  const checkout = architectureOf(ix, appView(ix, "checkout", null));

  it("puts the internet first, edge services next, and services outside AWS last", () => {
    expect(names(checkout.users)).toEqual(["Internet"]);
    expect(names(checkout.edge)).toEqual(["checkout-cdn"]);
    expect(checkout.regions.map((r) => r.region)).toEqual(["us-east-1"]);
  });

  it("draws a VPC as availability zones by subnet tier, with each resource across the zones of its subnets", () => {
    const prod = vpc(checkout, "prod-vpc");
    expect(prod.zones).toEqual(["us-east-1a", "us-east-1b"]);
    expect(prod.tiers.map((t) => t.kind)).toEqual(["public", "private"]);
    expect(placed(prod, "checkout-alb")).toMatchObject({ tier: "public", from: 0, to: 1, note: { label: "Subnets in 2 AZs" } });
    expect(placed(prod, "checkout-api")).toMatchObject({ tier: "private", from: 0, to: 1 });
    expect(prod.tiers[0].subnets.map((col) => col.map((s) => s.name))).toEqual([["prod-public-a"], ["prod-public-b"]]);
    expect(prod.tiers[0].by).toEqual(["name"]);
    expect(tierReading(prod.tiers[0])).toBe("From their names");
    expect(tierReading({ ...prod.tiers[0], by: [] })).toBe("Tier not known: route tables aren't read");
  });

  it("reads the subnet ids a scan stores, not only names", () => {
    const ids = ix.snap.nodes.map((n) => (n.name === "checkout-api" && n.id.includes("prod-cluster") ? { ...n, attrs: { ...n.attrs, subnets: ["subnet-02b3c4d5e6f708192", "subnet-03c4d5e6f708192a3"] } } : n));
    const byId = buildIndex({ ...snap, nodes: ids });
    expect(placed(vpc(architectureOf(byId, appView(byId, "checkout", null)), "prod-vpc"), "checkout-api")).toMatchObject({ tier: "private", from: 0, to: 1 });
  });

  it("draws a resource whose subnets skip a zone once per run of zones it covers", () => {
    const c = { ...subnet("prod-public-c", { az: "us-east-1c", auto_public_ip: true }), parent: "arn:aws:ec2:us-east-1:111122223333:vpc/vpc-0a1c2e3f405162738" };
    const nodes = [...ix.snap.nodes.map((n) => (n.name === "checkout-alb" ? { ...n, attrs: { ...n.attrs, subnets: ["prod-public-a", "prod-public-c"] } } : n)), c];
    const skip = buildIndex({ ...snap, nodes });
    const prod = vpc(architectureOf(skip, appView(skip, "checkout", null)), "prod-vpc");
    const alb = prod.tiers.flatMap((t) => t.placed).filter((p) => p.item.node?.name === "checkout-alb");
    expect(prod.zones).toEqual(["us-east-1a", "us-east-1b", "us-east-1c"]);
    expect(alb.map((p) => [p.from, p.to, p.continued ?? false])).toEqual([
      [0, 0, false],
      [2, 2, true],
    ]);
  });

  it("places a database in the subnets of its subnet group, with its availability-zone setting", () => {
    const prod = vpc(checkout, "prod-vpc");
    expect(placed(prod, "checkout-orders-db")).toMatchObject({ tier: "private", note: { label: "Multi-AZ" } });
  });

  it("groups what runs outside any VPC by what it does", () => {
    const [region] = checkout.regions;
    const group = (label: string) => names(region.services.find((g) => g.label === label)?.items ?? []);
    expect(group("Messaging and events")).toEqual(expect.arrayContaining(["checkout-order-events", "checkout-notifications"]));
    expect(group("Keys and secrets")).toContain("checkout/prod/db-credentials");
    expect(names(checkout.accountWide)).toContain("checkout-api-task-role");
  });

  it("draws a serverless app as its region's groups, with no VPC", () => {
    const billing = architectureOf(ix, appView(ix, "billing", null));
    expect(billing.regions[0].vpcs).toEqual([]);
    expect(names(billing.regions[0].services.find((g) => g.label === "Compute")!.items)).toContain("InvoiceProcessor");
    expect(names(billing.outside)).toContain("api.stripe.com");
  });

  it("puts NAT gateways in their subnets when their VPC is drawn", () => {
    const all = architectureOf(ix, everythingView(ix, null));
    expect(placed(vpc(all, "dev-vpc"), "nat-legacy-dev")).toMatchObject({ tier: "private", from: 0, to: 0 });
  });

  it("says when something that could span zones has subnets in only one", () => {
    const only = ix.snap.nodes.map((n) => (n.name === "checkout-api" && n.id.includes("prod-cluster") ? { ...n, attrs: { ...n.attrs, subnets: ["prod-private-a"] } } : n));
    const one = buildIndex({ ...snap, nodes: only });
    const prod = vpc(architectureOf(one, everythingView(one, null)), "prod-vpc");
    expect(placed(prod, "checkout-api")?.note).toEqual({ label: "Subnets in 1 AZ", zones: 1 });
    expect(placed(prod, "reports-worker")?.note).toBeUndefined();
  });
});

describe("subnet tiers", () => {
  it("come from the subnet's name, then from whether it gives instances public IPs", () => {
    expect(subnetTier(subnet("prod-public-a", { auto_public_ip: false }))).toBe("public");
    expect(subnetTier(subnet("prod-private-a", { auto_public_ip: true }))).toBe("private");
    expect(subnetTier(subnet("app-a", { auto_public_ip: true }))).toBe("public");
    expect(subnetTier(subnet("app-a", { auto_public_ip: false }))).toBe("subnets");
  });

  it("say how they were read", () => {
    expect(subnetReading(subnet("prod-public-a", {}))).toEqual({ tier: "public", by: "name" });
    expect(subnetReading(subnet("app-a", { auto_public_ip: true }))).toEqual({ tier: "public", by: "public_ips" });
    expect(subnetReading(subnet("app-a", {}))).toEqual({ tier: "subnets", by: null });
  });

  it("read the names CloudFormation, CDK and eksctl give subnets", () => {
    expect(subnetTier(subnet("PrivateSubnet1", {}))).toBe("private");
    expect(subnetTier(subnet("MyStack-PublicSubnetA", {}))).toBe("public");
    expect(subnetTier(subnet("eksctl-x/SubnetPrivateUSEAST1A", {}))).toBe("private");
  });
});

describe("availability zones of a resource", () => {
  it("are those of its subnets", () => {
    const api = ix.byId.get("arn:aws:ecs:us-east-1:111122223333:service/prod-cluster/checkout-api")!;
    expect(zonesOf(ix, api)).toEqual(["us-east-1a", "us-east-1b"]);
    expect(zonesOf(ix, byName("InvoicesTable"))).toEqual([]);
  });
});

describe("where a component runs, in its panel", () => {
  it("says a CDN runs at the edge, as the diagram draws it outside every region", () => {
    expect(whereItRuns(ix, byName("checkout-cdn"))).toBe("Global, at AWS edge locations");
  });

  it("names the VPC, the region and the zones of one inside a VPC, and says there is none only of what could be in one", () => {
    const api = ix.byId.get("arn:aws:ecs:us-east-1:111122223333:service/prod-cluster/checkout-api")!;
    expect(whereItRuns(ix, api)).toMatch(/, us-east-1, 2 AZs$/);
    expect(whereItRuns(ix, byName("InvoiceProcessor"))).toBe("No VPC, us-east-1");
    expect(whereItRuns(ix, byName("InvoicesTable"))).toBe("us-east-1");
    // A scan that couldn't read the network doesn't know: what has subnets is in some VPC.
    const lost = { ...byName("InvoiceProcessor"), attrs: { subnets: ["subnet-1"] } };
    expect(whereItRuns(ix, lost)).toBe("us-east-1");
    expect(whereItRuns(ix, { ...byName("InvoiceProcessor"), attrs: { placeholder: true } })).toBe("us-east-1");
    // Its kind says it already: an external service, the internet.
    expect(whereItRuns(ix, byName("api.stripe.com"))).toBeNull();
    expect(whereItRuns(ix, byName("ci-deploy-2023"))).toBe("Global, as IAM is");
  });
});
