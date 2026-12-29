// Words for things: kinds of resource, connection verbs, evidence, how apps were inferred.
import type { ArchNode, EdgeKind, Env, EvidenceKind, Layer, Method } from "./types";

interface KindInfo {
  layer: Layer;
  label: string; // what a person calls it
}

const KINDS: Record<string, KindInfo> = {
  account: { layer: "scope", label: "AWS account" },
  region: { layer: "scope", label: "Region" },
  availability_zone: { layer: "scope", label: "Availability zone" },
  vpc: { layer: "network", label: "VPC" },
  subnet: { layer: "network", label: "Subnet" },
  security_group: { layer: "network", label: "Security group" },
  route_table: { layer: "network", label: "Route table" },
  internet_gateway: { layer: "network", label: "Internet gateway" },
  nat_gateway: { layer: "network", label: "NAT gateway" },
  vpc_endpoint: { layer: "network", label: "VPC endpoint" },
  transit_gateway: { layer: "network", label: "Transit gateway" },
  cloud_front: { layer: "edge", label: "CloudFront distribution" },
  api_gateway: { layer: "edge", label: "API Gateway" },
  load_balancer: { layer: "edge", label: "Load balancer" },
  target_group: { layer: "edge", label: "Target group" },
  route53_zone: { layer: "edge", label: "Route 53 zone" },
  ec2_instance: { layer: "compute", label: "EC2 instance" },
  lambda_function: { layer: "compute", label: "Lambda function" },
  ecs_cluster: { layer: "compute", label: "ECS cluster" },
  ecs_service: { layer: "compute", label: "ECS service" },
  eks_cluster: { layer: "compute", label: "EKS cluster" },
  sqs_queue: { layer: "integration", label: "SQS queue" },
  sns_topic: { layer: "integration", label: "SNS topic" },
  event_bus: { layer: "integration", label: "EventBridge bus" },
  event_rule: { layer: "integration", label: "EventBridge rule" },
  state_machine: { layer: "integration", label: "Step Functions" },
  kinesis_stream: { layer: "integration", label: "Kinesis stream" },
  rds_instance: { layer: "data", label: "RDS instance" },
  rds_cluster: { layer: "data", label: "Aurora / RDS cluster" },
  dynamo_table: { layer: "data", label: "DynamoDB table" },
  s3_bucket: { layer: "data", label: "S3 bucket" },
  elasti_cache: { layer: "data", label: "ElastiCache" },
  iam_role: { layer: "identity", label: "IAM role" },
  iam_policy: { layer: "identity", label: "IAM policy" },
  secret: { layer: "identity", label: "Secret" },
  ssm_parameter: { layer: "identity", label: "SSM parameter" },
  kms_key: { layer: "identity", label: "KMS key" },
  internet: { layer: "external", label: "Internet" },
  external_endpoint: { layer: "external", label: "External service" },
};

/** Every kind of resource with a name and an icon of its own. */
export const KIND_TYPES: readonly string[] = Object.keys(KINDS);

/** Readable names for types without a dedicated kind. */
const OTHER: Record<string, KindInfo> = {
  "AWS::EC2::EIP": { layer: "network", label: "Elastic IP" },
  "AWS::OpenSearchService::Domain": { layer: "data", label: "OpenSearch domain" },
};

export function kindInfo(n: Pick<ArchNode, "kind">): KindInfo {
  const k = KINDS[n.kind.type] ?? (n.kind.name ? OTHER[n.kind.name] : undefined);
  if (k) return k;
  // `Other("AWS::OpenSearchService::Domain")` → "OpenSearchService Domain"
  const parts = (n.kind.name ?? "Resource").split("::").slice(1);
  return { layer: "compute", label: parts.join(" ") || "Resource" };
}

export const layerOf = (n: Pick<ArchNode, "kind">): Layer => kindInfo(n).layer;

/** Plurals that adding an "s" gets wrong. */
const PLURAL: Record<string, string> = {
  "EventBridge bus": "EventBridge buses",
  "Step Functions": "Step Functions state machines",
  ElastiCache: "ElastiCache clusters",
  "IAM policy": "IAM policies",
  Internet: "Internet",
};

/** Kinds that are common names, not services: no capital inside a sentence. */
const COMMON = /^(Security group|Load balancer|Target group|Route table|Internet gateway|Transit gateway|Availability zone|Region|Subnet|Secret|External service)$/;

/** A kind's label inside a sentence: "security group", "Lambda function". */
export const inSentence = (label: string): string => (COMMON.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);

/** "Lambda functions", "EventBridge buses": a kind's label for more than one. */
export const pluralOf = (label: string): string => PLURAL[label] ?? (label.endsWith("s") ? label : `${label}s`);

/** "7 Lambda functions", "7 EventBridge buses", "7 Step Functions state machines". */
export const groupLabel = (count: number, kind: string): string => `${count} ${pluralOf(inSentence(kind))}`;

export const EDGE_VERB: Record<EdgeKind, string> = {
  invokes: "invokes",
  reads: "reads",
  writes: "writes",
  publishes: "publishes to",
  subscribes: "subscribes to",
  routes_to: "routes to",
  exposed_via: "exposed via",
  uses_secret: "uses secret",
  encrypted_with: "encrypted with",
  assumes_role: "assumes",
  network_reachable: "can reach",
};

/** Connections that are how a component is set up (roles, keys, secrets, network reach), not what it does. */
export const SETUP_KINDS: ReadonlySet<EdgeKind> = new Set<EdgeKind>(["assumes_role", "uses_secret", "encrypted_with", "network_reachable", "exposed_via"]);

/** A line's verb, as SQS and HTTP say it: a function sends to a queue, and calls an API outside the account. */
export const edgeVerbTo = (kind: EdgeKind, target?: string) =>
  kind === "publishes" && target === "sqs_queue" ? "sends to" : kind === "invokes" && target === "external_endpoint" ? "calls" : EDGE_VERB[kind];

/**
 * Human name for a resource. CloudFormation physical names look like
 * `BillingStack-prod-InvoiceProcessor9F3A21-XK2`; people know it as `InvoiceProcessor`. A bucket's
 * account number, there to be unique in all of AWS, says nothing here. Mirrors `display_name` in
 * sprawlr-domain.
 */
export function displayName(n: ArchNode): string {
  const name = (n.account && n.name.replace(`-${n.account}`, "")) || n.name;
  const stack = n.tags["aws:cloudformation:stack-name"];
  if (!stack || !name.toLowerCase().startsWith(stack.toLowerCase() + "-")) return name;
  return withoutGenerated(name.slice(stack.length + 1)) || name;
}

/** The random end CloudFormation gives a name: `CreateOrder-hB2mVfiVSZ1D`. */
const RANDOM_END = /-(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Z])[A-Za-z0-9]{12,13}$/;
/** A CDK hash: starts with a digit (`9F3A21`, `3c2b1a`), optionally followed by `-XK2`. */
const HASH_END = /^(.+?)-?(\d[A-Z0-9]{5,}|\d[a-z0-9]{5,})(-[A-Za-z0-9]+)?$/;

const withoutGenerated = (rest: string) => rest.replace(RANDOM_END, "").replace(HASH_END, "$1");

const ONLY_ENV = /^[-_/](prod|production|stg|stage|staging|test|qa|uat|dev|development|sandbox)$/i;

/**
 * A component's name inside its app's box, where the app needs no saying again:
 * `acme-orders-events-table` in `orders` is `events-table`. The whole name when nothing would be left.
 */
export function nameWithin(app: string, name: string): string {
  const at = name.toLowerCase().indexOf(app.toLowerCase());
  if (at < 0 || (at > 0 && !/[^a-z0-9]/i.test(name[at - 1]))) return name;
  const rest = name.slice(at + app.length);
  // A domain keeps its whole name, and a number or an environment alone names nothing.
  return /^[-_/].*[a-z]/i.test(rest) && !ONLY_ENV.test(rest) ? rest.slice(1) : name;
}

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  observed: "Seen in traffic",
  declared: "Configured",
  permitted: "Allowed by IAM",
};

/** Where a piece of evidence was read, the way a person would look for it in AWS. */
const SOURCE: Record<string, string> = {
  "elb:target_group": "Load balancer target group",
  vpc_flow_logs: "VPC Flow Logs",
  xray: "X-Ray traces",
  "apigateway:integration": "API Gateway integration",
  "apigateway:public_endpoint": "API Gateway public endpoint",
  "cloudfront:origin": "CloudFront origin",
  "cloudfront:viewer": "CloudFront viewers",
  "ec2:instance_profile": "EC2 instance profile",
  "ec2:security_group_ingress": "Security group ingress rule",
  "ecs:task_definition.secrets": "ECS task definition secrets",
  "ecs:task_role": "ECS task role",
  "events:rule_target": "EventBridge rule target",
  "lambda:event_source_mapping": "Lambda event source mapping",
  "lambda:role": "Lambda execution role",
  "rds:kms_key_id": "RDS encryption key",
  "s3:bucket_encryption": "S3 bucket encryption",
  "s3:notification": "S3 event notification",
  "sns:subscription": "SNS subscription",
  "sqs:redrive_policy": "SQS redrive policy",
  "states:definition": "Step Functions definition",
};

export function evidenceSource(source: string): string {
  if (SOURCE[source]) return SOURCE[source];
  if (source.startsWith("env:")) return `Environment variable ${source.slice(4)}`;
  if (source.startsWith("iam:role/")) return `IAM role ${source.slice(9)}`;
  if (source.startsWith("cloudwatch:")) return `CloudWatch metric ${source.slice(11)}`;
  return source;
}

export const METHOD_LABEL: Record<Method, string> = {
  tag: "from a tag",
  stack: "from its CloudFormation stack",
  account: "from its account",
  naming: "guessed from its name",
  containment: "inherited from where it runs",
  graph: "inferred from its connections",
  llm: "suggested by AI",
  user_override: "set by you",
};

export const envName = (e: Env): string => (typeof e === "string" ? e : e.custom);
