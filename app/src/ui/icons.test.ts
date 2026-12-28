import { describe, expect, it } from "vitest";
import { DESIGN_KINDS, KIND_TYPES, SNAPSHOT_KIND } from "../domain";
import { iconOf, KIND_ICONS, UI_ICONS } from "./icons";

describe("icons", () => {
  it("draws every kind of resource sprawlr names", () => {
    expect(KIND_TYPES.filter((k) => !KIND_ICONS[k])).toEqual([]);
  });

  it("draws every component a design can have", () => {
    expect(DESIGN_KINDS.filter((k) => !KIND_ICONS[SNAPSHOT_KIND[k.kind]])).toEqual([]);
  });

  it("tells apart the kinds that meet on a diagram", () => {
    const met = ["lambda_function", "ec2_instance", "ecs_service", "sqs_queue", "sns_topic", "event_bus", "state_machine", "dynamo_table", "rds_instance", "s3_bucket", "api_gateway", "load_balancer", "cloud_front", "internet", "external_endpoint"];
    expect(new Set(met.map((k) => KIND_ICONS[k])).size).toBe(met.length);
  });

  it("draws a type sprawlr has no icon for as a component like any other", () => {
    expect(iconOf({ type: "lambda_function" })).toBe(KIND_ICONS.lambda_function);
    expect(iconOf({ type: "other", name: "AWS::OpenSearchService::Domain" })).toBe(KIND_ICONS["AWS::OpenSearchService::Domain"]);
    const unknown = iconOf({ type: "other", name: "AWS::WAFv2::WebACL" });
    expect(unknown).toMatch(/^M/);
    expect(Object.values(KIND_ICONS)).not.toContain(unknown);
  });

  it("is only paths", () => {
    for (const d of [...Object.values(KIND_ICONS), ...Object.values(UI_ICONS)]) expect(d).toMatch(/^M[\d\s.,MmHhVvLlCcSsAaZz-]+$/);
  });
});
