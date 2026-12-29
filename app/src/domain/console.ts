// Where a component is in the AWS console: its own page, and its logs in CloudWatch. Pure: from what
// the scan read to an address, or null when there is none to give.
import type { ArchNode } from "./types";

export interface LogGroup {
  name: string;
  /** Its last 24 hours in CloudWatch. */
  url: string | null;
}

const DAY_MS = 24 * 3600 * 1000;
const enc = encodeURIComponent;

/** The resource part of an ARN: `function:orders-api`, `table/orders`. Only the commercial partition's console is known. */
function resourceOf(n: ArchNode): string | null {
  const [arn, partition, , , , ...resource] = n.id.split(":");
  return arn === "arn" && partition === "aws" ? resource.join(":") : null;
}

const lastOf = (resource: string) => resource.split("/").pop()!;

type Page = (n: ArchNode, resource: string, region: string) => string | null;
const inRegion = (path: (n: ArchNode, resource: string, region: string) => string): Page => (n, resource, region) =>
  region ? `https://${region}.console.aws.amazon.com/${path(n, resource, region)}` : null;
const global = (path: (n: ArchNode, resource: string) => string): Page => (n, resource) => `https://console.aws.amazon.com/${path(n, resource)}`;

const PAGES: Record<string, Page> = {
  lambda_function: inRegion((n, _, r) => `lambda/home?region=${r}#/functions/${enc(n.name)}`),
  ecs_service: inRegion((_, res, r) => {
    const [, cluster, service] = res.split("/");
    return service ? `ecs/v2/clusters/${enc(cluster)}/services/${enc(service)}/health?region=${r}` : `ecs/v2/clusters?region=${r}`;
  }),
  ecs_cluster: inRegion((_, res, r) => `ecs/v2/clusters/${enc(lastOf(res))}/services?region=${r}`),
  ec2_instance: inRegion((_, res, r) => `ec2/home?region=${r}#InstanceDetails:instanceId=${enc(lastOf(res))}`),
  load_balancer: inRegion((n, _, r) => `ec2/home?region=${r}#LoadBalancer:loadBalancerArn=${n.id}`),
  nat_gateway: inRegion((_, res, r) => `vpcconsole/home?region=${r}#NatGatewayDetails:natGatewayId=${enc(lastOf(res))}`),
  security_group: inRegion((_, res, r) => `ec2/home?region=${r}#SecurityGroup:groupId=${enc(lastOf(res))}`),
  api_gateway: inRegion((_, res, r) =>
    // HTTP and WebSocket APIs are `/apis/<id>`, REST ones `/restapis/<id>`.
    res.startsWith("/restapis/") ? `apigateway/main/apis/${enc(lastOf(res))}/resources?api=${enc(lastOf(res))}&region=${r}` : `apigateway/main/api-detail?api=${enc(lastOf(res))}&region=${r}`,
  ),
  sqs_queue: inRegion((n, res, r) => `sqs/v3/home?region=${r}#/queues/${enc(`https://sqs.${r}.amazonaws.com/${n.id.split(":")[4]}/${res}`)}`),
  sns_topic: inRegion((n, _, r) => `sns/v3/home?region=${r}#/topic/${n.id}`),
  event_bus: inRegion((n, _, r) => `events/home?region=${r}#/eventbus/${enc(n.name)}`),
  state_machine: inRegion((n, _, r) => `states/home?region=${r}#/statemachines/view/${enc(n.id)}`),
  kinesis_stream: inRegion((n, _, r) => `kinesis/home?region=${r}#/streams/details/${enc(n.name)}/monitoring`),
  dynamo_table: inRegion((n, _, r) => `dynamodbv2/home?region=${r}#table?name=${enc(n.name)}`),
  rds_instance: inRegion((_, res, r) => `rds/home?region=${r}#database:id=${enc(res.replace(/^db:/, ""))};is-cluster=false`),
  rds_cluster: inRegion((_, res, r) => `rds/home?region=${r}#database:id=${enc(res.replace(/^cluster:/, ""))};is-cluster=true`),
  secret: inRegion((n, _, r) => `secretsmanager/secret?name=${enc(n.name)}&region=${r}`),
  kms_key: inRegion((_, res, r) => `kms/home?region=${r}#/kms/keys/${enc(lastOf(res))}`),
  s3_bucket: global((n) => `s3/buckets/${enc(n.name)}`),
  cloud_front: global((_, res) => `cloudfront/v4/home#/distributions/${enc(lastOf(res))}`),
  route53_zone: global((_, res) => `route53/v2/hostedzones#ListRecordSets/${enc(lastOf(res))}`),
  "AWS::EC2::EIP": inRegion((_, res, r) => `ec2/home?region=${r}#ElasticIpDetails:AllocationId=${enc(lastOf(res))}`),
  iam_role: global((n) => `iam/home#/roles/details/${enc(n.name)}`),
};

/** The component's own page in the AWS console. */
export function consoleUrl(n: ArchNode): string | null {
  const resource = resourceOf(n);
  return resource === null ? null : (PAGES[n.kind.type === "other" ? (n.kind.name ?? "") : n.kind.type]?.(n, resource, regionOf(n)) ?? null);
}

/** The region goes into the address before the console's own name, so only what is shaped like one is used. */
const REGION = /^[a-z]{2}(-[a-z]+)+-\d+$/;
const regionOf = (n: ArchNode) => {
  const region = n.region ?? n.id.split(":")[3] ?? "";
  return REGION.test(region) ? region : "";
};

/** CloudWatch writes what comes after its `#` with `$` for `%`, and a group's name encoded twice. */
const inHash = (s: string) => enc(s).replace(/%/g, "$");
const LAST_DAY = inHash(`?start=-${DAY_MS}`);

/** Where a component writes its logs, each with its last 24 hours in CloudWatch. */
export function logGroupsOf(n: ArchNode): LogGroup[] {
  const names = Array.isArray(n.attrs?.log_groups) ? (n.attrs.log_groups as string[]) : [];
  const region = regionOf(n);
  const known = resourceOf(n) !== null && !!region;
  return names.map((name) => ({
    name,
    url: known ? `https://${region}.console.aws.amazon.com/cloudwatch/home?region=${region}#logsV2:log-groups/log-group/${inHash(enc(name))}/log-events${LAST_DAY}` : null,
  }));
}
