import { describe, expect, it } from "vitest";
import { connectionsCounted, sentence, withEnv } from ".";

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

describe("a name from another environment", () => {
  it("says which, in brackets, and nothing for the one shown", () => {
    expect(withEnv("report-generator", "dev")).toBe("report-generator (dev)");
    expect(withEnv("report-generator", undefined)).toBe("report-generator");
  });
});
