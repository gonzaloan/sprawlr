import { describe, expect, it } from "vitest";
import { nothingHappened, type Metric } from ".";

const metric = (label: string, summary: number | null, unit = "count") => ({ key: label, label, unit, summary, summary_label: "last 24 h", values: [], alert: false }) as unknown as Metric;

describe("a day in which nothing happened", () => {
  it("is one sentence, not a row of zeros", () => {
    expect(nothingHappened([metric("Write units", 0), metric("Read units", 0), metric("Write throttles", 0)])).toBe("No write units, read units or write throttles.");
    expect(nothingHappened([metric("Requests", 0)])).toBe("No requests.");
    // Nothing ran, so there is no duration to give.
    expect(nothingHappened([metric("Invocations", 0), metric("Duration p95", null, "ms")])).toBe("No invocations.");
  });

  it("isn't said when something did, or when nothing was measured", () => {
    expect(nothingHappened([metric("Invocations", 9), metric("Errors", 0)])).toBeNull();
    expect(nothingHappened([metric("CPU", 0, "%")])).toBeNull();
    expect(nothingHappened([metric("Invocations", null)])).toBeNull();
    expect(nothingHappened([])).toBeNull();
  });

  it("isn't said of a queue with a message that waited, even if none waits now", () => {
    const now = (label: string, values: number[], alert: string | null = null) => ({ ...metric(label, 0), summary_label: "latest", values, alert }) as unknown as Metric;
    const sent = metric("Messages sent", 0);
    expect(nothingHappened([sent, now("Oldest message age", [0, 7200, 0], "Oldest message age reached 7200 s")])).toBeNull();
    expect(nothingHappened([sent, now("Messages waiting", [0, 1, 0])])).toBeNull();
    // What it holds now is no count of the day.
    expect(nothingHappened([sent, now("Messages waiting", [0, 0]), now("Oldest message age", [0, 0])])).toBe("No messages sent.");
  });
});
