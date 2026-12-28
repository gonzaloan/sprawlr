import { describe, expect, it } from "vitest";
import { connectionsCounted, fitsIn, linesOf, loadSaid, sentence, stepsSaid, withEnv } from ".";

describe("a phrase starting a sentence", () => {
  it("starts with a capital, the rest as it is", () => {
    expect(sentence("about 0.7 concurrent executions at the busiest hour")).toBe("About 0.7 concurrent executions at the busiest hour");
    expect(sentence("12 connections of 1,000")).toBe("12 connections of 1,000");
    expect(sentence("")).toBe("");
  });
});

describe("a count of connections", () => {
  it("counts what is listed, the ones only IAM allows apart", () => {
    expect(connectionsCounted(3, 0)).toBe("3");
    expect(connectionsCounted(1, 2)).toBe("1 + 2 allowed by IAM");
    expect(connectionsCounted(0, 2)).toBe("2 allowed by IAM");
  });
});

describe("how many lines a name takes", () => {
  it("wraps where a name may, as a browser does", () => {
    expect(linesOf("sync", 16)).toBe(1);
    expect(linesOf("integrations.examplestore.dev", 16)).toBe(2);
    expect(linesOf("acme-checkout-customer-site", 16)).toBe(2);
    expect(linesOf("hawthorne-checkout-customer-site", 16)).toBe(3);
    expect(linesOf("CheckoutOrdersProcessor", 16)).toBe(2);
  });

  it("fits in two lines only when no word of it is longer than a line", () => {
    expect(fitsIn("checkout-notifications", 13, 2)).toBe(true);
    expect(fitsIn("BillingStack-prod-InvoiceProcessor", 13, 2)).toBe(false);
    expect(fitsIn("transformations", 13, 2)).toBe(false);
  });
});

describe("the steps a line carries", () => {
  it("says a run of three or more by its ends, so a badge stays short", () => {
    expect(stepsSaid([4])).toBe("4");
    expect(stepsSaid([4, 5])).toBe("4, 5");
    expect(stepsSaid([3, 4, 5, 6, 7])).toBe("3–7");
    expect(stepsSaid([1, 3, 4, 5, 9])).toBe("1, 3–5, 9");
  });
});

describe("a component's load", () => {
  const load = { node: "a", utilization: 0.1, basis: "about 2.3 requests per second at the busiest hour", limit: "10,000 rps" };
  it("gives the figure of a limit only when it is near enough to matter", () => {
    expect(loadSaid({ ...load, headroom: 4.27 })).toBe("About 2.3 requests per second at the busiest hour. Reaches its limit at 4.2× today's traffic.");
    expect(loadSaid({ ...load, headroom: 931784 })).toBe("About 2.3 requests per second at the busiest hour, far from its limit.");
    expect(loadSaid({ ...load, headroom: null })).toBe("About 2.3 requests per second at the busiest hour, with no limit in sight.");
  });
});

describe("a name from another environment", () => {
  it("says which, in brackets, and nothing for the one shown", () => {
    expect(withEnv("report-generator", "dev")).toBe("report-generator (dev)");
    expect(withEnv("report-generator", undefined)).toBe("report-generator");
  });
});
