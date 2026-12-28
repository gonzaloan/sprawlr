import { describe, expect, it } from "vitest";
import { KIND_TYPES, consoleUrl, logGroupsOf, type ArchNode } from ".";

const node = (type: string, id: string, name: string, more: Partial<ArchNode> = {}): ArchNode => ({
  id,
  kind: { type },
  name,
  account: "111122223333",
  region: "eu-west-1",
  parent: null,
  aliases: [],
  app: null,
  env: null,
  tags: {},
  attrs: null,
  health: "unknown",
  ...more,
});
const lambda = node("lambda_function", "arn:aws:lambda:eu-west-1:111122223333:function:orders-api", "orders-api", { attrs: { log_groups: ["/aws/lambda/orders-api"] } });

describe("a component in the AWS console", () => {
  it("opens its own page, in its region", () => {
    expect(consoleUrl(lambda)).toBe("https://eu-west-1.console.aws.amazon.com/lambda/home?region=eu-west-1#/functions/orders-api");
    expect(consoleUrl(node("ecs_service", "arn:aws:ecs:eu-west-1:111122223333:service/prod/orders", "orders"))).toContain("/ecs/v2/clusters/prod/services/orders/");
    expect(consoleUrl(node("dynamo_table", "arn:aws:dynamodb:eu-west-1:111122223333:table/orders", "orders"))).toContain("#table?name=orders");
  });

  it("opens what costs money by being there, to check it before removing it", () => {
    expect(consoleUrl(node("nat_gateway", "arn:aws:ec2:eu-west-1:111122223333:natgateway/nat-1", "nat"))).toContain("/vpcconsole/home?region=eu-west-1#NatGatewayDetails:natGatewayId=nat-1");
    const ip = node("other", "arn:aws:ec2:eu-west-1:111122223333:eip/eipalloc-1", "203.0.113.24", { kind: { type: "other", name: "AWS::EC2::EIP" } });
    expect(consoleUrl(ip)).toContain("/ec2/home?region=eu-west-1#ElasticIpDetails:AllocationId=eipalloc-1");
  });

  it("opens what isn't regional without one", () => {
    expect(consoleUrl(node("s3_bucket", "arn:aws:s3:::orders-files", "orders-files", { region: null }))).toBe("https://console.aws.amazon.com/s3/buckets/orders-files");
    expect(consoleUrl(node("cloud_front", "arn:aws:cloudfront::111122223333:distribution/E1ABC", "shop.example.com", { region: null }))).toBe("https://console.aws.amazon.com/cloudfront/v4/home#/distributions/E1ABC");
  });

  it("gives no address rather than a wrong one", () => {
    expect(consoleUrl(node("internet", "internet", "Internet"))).toBeNull();
    expect(consoleUrl(node("elasti_cache", "arn:aws:elasticache:eu-west-1:111122223333:cluster:c", "c"))).toBeNull();
    const china = { ...lambda, id: "arn:aws-cn:lambda:cn-north-1:111122223333:function:orders-api", region: "cn-north-1" };
    expect(consoleUrl(china)).toBeNull();
    expect(logGroupsOf(china)[0].url).toBeNull();
  });

  it("only ever leaves for the console, whatever a resource is called", () => {
    const nasty = "a?b#c/../@example.com";
    for (const type of KIND_TYPES) {
      const url = consoleUrl(node(type, `arn:aws:x:eu-west-1:111122223333:${nasty}`, nasty));
      if (url) expect(new URL(url).host, type).toMatch(/^(eu-west-1\.)?console\.aws\.amazon\.com$/);
    }
  });
});
