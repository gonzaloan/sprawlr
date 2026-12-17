// Words for things: kinds of resource, connection verbs, evidence, how apps were inferred.
import type { ArchNode, EdgeKind, Env, EvidenceKind, Layer, Method } from "./types";



interface KindInfo {
  layer: Layer;
  label: string; // what a person calls it
  glyph: string; // short mark shown on the map
}

const KINDS: Record<string, KindInfo> = {
  account: { layer: "scope", label: "AWS account", glyph: "ACC" },
  region: { layer: "scope", label: "Region", glyph: "RGN" },
  availability_zone: { layer: "scope", label: "Availability zone", glyph: "AZ" },
  vpc: { layer: "network", label: "VPC", glyph: "VPC" },
  subnet: { layer: "network", label: "Subnet", glyph: "SN" },
  security_group: { layer: "network", label: "Security group", glyph: "SG" },
  route_table: { layer: "network", label: "Route table", glyph: "RT" },
  internet_gateway: { layer: "network", label: "Internet gateway", glyph: "IGW" },
  nat_gateway: { layer: "network", label: "NAT gateway", glyph: "NAT" },
  vpc_endpoint: { layer: "network", label: "VPC endpoint", glyph: "VPE" },
  transit_gateway: { layer: "network", label: "Transit gateway", glyph: "TGW" },
  cloud_front: { layer: "edge", label: "CloudFront distribution", glyph: "CF" },
  api_gateway: { layer: "edge", label: "API Gateway", glyph: "API" },
  load_balancer: { layer: "edge", label: "Load balancer", glyph: "ALB" },
  target_group: { layer: "edge", label: "Target group", glyph: "TG" },
  route53_zone: { layer: "edge", label: "Route 53 zone", glyph: "R53" },
  ec2_instance: { layer: "compute", label: "EC2 instance", glyph: "EC2" },
  lambda_function: { layer: "compute", label: "Lambda function", glyph: "λ" },
  ecs_cluster: { layer: "compute", label: "ECS cluster", glyph: "ECS" },
  ecs_service: { layer: "compute", label: "ECS service", glyph: "ECS" },
  eks_cluster: { layer: "compute", label: "EKS cluster", glyph: "EKS" },
  sqs_queue: { layer: "integration", label: "SQS queue", glyph: "SQS" },
  sns_topic: { layer: "integration", label: "SNS topic", glyph: "SNS" },
  event_bus: { layer: "integration", label: "EventBridge bus", glyph: "EVB" },
  event_rule: { layer: "integration", label: "EventBridge rule", glyph: "EVR" },
  state_machine: { layer: "integration", label: "Step Functions", glyph: "SFN" },
  kinesis_stream: { layer: "integration", label: "Kinesis stream", glyph: "KDS" },
  rds_instance: { layer: "data", label: "RDS instance", glyph: "RDS" },
  rds_cluster: { layer: "data", label: "Aurora / RDS cluster", glyph: "RDS" },
  dynamo_table: { layer: "data", label: "DynamoDB table", glyph: "DDB" },
  s3_bucket: { layer: "data", label: "S3 bucket", glyph: "S3" },
  elasti_cache: { layer: "data", label: "ElastiCache", glyph: "EC" },
  iam_role: { layer: "identity", label: "IAM role", glyph: "IAM" },
  iam_policy: { layer: "identity", label: "IAM policy", glyph: "POL" },
  secret: { layer: "identity", label: "Secret", glyph: "SEC" },
  ssm_parameter: { layer: "identity", label: "SSM parameter", glyph: "SSM" },
  kms_key: { layer: "identity", label: "KMS key", glyph: "KMS" },
  internet: { layer: "external", label: "Internet", glyph: "WWW" },
  external_endpoint: { layer: "external", label: "External service", glyph: "EXT" },
};

/** Readable names for types without a dedicated kind. */
const OTHER: Record<string, KindInfo> = {
  "AWS::EC2::EIP": { layer: "network", label: "Elastic IP", glyph: "EIP" },
  "AWS::OpenSearchService::Domain": { layer: "data", label: "OpenSearch domain", glyph: "OS" },
};

export function kindInfo(n: ArchNode): KindInfo {
  const k = KINDS[n.kind.type] ?? (n.kind.name ? OTHER[n.kind.name] : undefined);
  if (k) return k;
  // `Other("AWS::OpenSearchService::Domain")` → "OpenSearchService Domain"
  const parts = (n.kind.name ?? "Resource").split("::").slice(1);
  return { layer: "compute", label: parts.join(" ") || "Resource", glyph: (parts[0] ?? "?").slice(0, 3).toUpperCase() };
}

export const layerOf = (n: ArchNode): Layer => kindInfo(n).layer;

/** Plurals that adding an "s" gets wrong. */
const PLURAL: Record<string, string> = {
  "EventBridge bus": "EventBridge buses",
  "Step Functions": "Step Functions state machines",
  ElastiCache: "ElastiCache clusters",
  "IAM policy": "IAM policies",
  Internet: "Internet",
};

/** "Lambda functions", "EventBridge buses": a kind's label for more than one. */
export const pluralOf = (label: string): string => PLURAL[label] ?? (label.endsWith("s") ? label : `${label}s`);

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
 * `BillingStack-prod-InvoiceProcessor9F3A21-XK2`; people know it as `InvoiceProcessor`.
 */
export function displayName(n: ArchNode): string {
  const stack = n.tags["aws:cloudformation:stack-name"];
  if (!stack || !n.name.toLowerCase().startsWith(stack.toLowerCase() + "-")) return n.name;
  const rest = n.name.slice(stack.length + 1);
  // Generated suffix: starts with a digit (`9F3A21`, `3c2b1a`), optionally followed by `-XK2`.
  const m = rest.match(/^(.+?)(\d[A-Z0-9]{5,}|\d[a-z0-9]{5,})(-[A-Za-z0-9]+)?$/);
  return (m ? m[1] : rest) || n.name;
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
