// The icons, as one path each on a 24 × 24 grid, drawn with a line (Icon.tsx): the same hand for what
// runs in the account and for the app's own controls. They are sprawlr's, not AWS's.
import type { ArchNode } from "../domain";

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const box = (x: number, y: number, w: number, h: number, r = 1.5) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;
const HEXAGON = "M12 3.2 19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6z";
const SHIELD = "M12 3.4 19 6v5.4c0 4.4-2.9 7.4-7 9.2-4.1-1.8-7-4.8-7-9.2V6z";
const CLOUD = "M7.2 18.5a4.3 4.3 0 0 1-.7-8.6 5.8 5.8 0 0 1 11.1 1.3 3.7 3.7 0 0 1-.2 7.3z";
const GLOBE = `${circle(12, 12, 8.5)}M3.5 12h17M12 3.5c2.4 2.5 3.6 5.3 3.6 8.5s-1.2 6-3.6 8.5c-2.4-2.5-3.6-5.3-3.6-8.5s1.2-6 3.6-8.5z`;
const BOTH_WAYS = "M4 8.5h14.5l-3.5-3.5M20 15.5H5.5l3.5 3.5";
const DRUM = "M5 6.2c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7-3.1-2.7-7-2.7-7 1.2-7 2.7zM5 6.2v11.6c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7V6.2M5 12c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7";

/** What each kind of resource looks like, by its type in the snapshot. */
export const KIND_ICONS: Record<string, string> = {
  account: CLOUD,
  region: `${circle(12, 10, 2.4)}M12 21s6.6-5.6 6.6-11a6.6 6.6 0 0 0-13.2 0c0 5.4 6.6 11 6.6 11z`,
  availability_zone: `${box(4, 4, 7, 7)}${box(13, 13, 7, 7)}M14 7.5h3.5V11M10 16.5H6.5V13`,
  vpc: CLOUD,
  subnet: `${box(4, 4, 16, 16, 2)}M4 12h16M12 4v16`,
  security_group: SHIELD,
  route_table: "M12 3.5v17M6 5.5h10.5l2.5 2.7-2.5 2.8H6zM18 13H8l-2.5 2.5L8 18h10z",
  internet_gateway: `${circle(12, 12, 8.5)}M12 16.5v-9M8.5 11 12 7.5 15.5 11`,
  nat_gateway: BOTH_WAYS,
  vpc_endpoint: `${circle(6.5, 12, 3)}${circle(17.5, 12, 3)}M9.5 12h5`,
  transit_gateway: BOTH_WAYS,
  cloud_front: `${circle(12, 12, 2.6)}${circle(12, 12, 8.5)}M12 3.5v5.9M4.6 16.2l5.1-2.9M19.4 16.2l-5.1-2.9`,
  api_gateway: "M8 7.5 3.5 12 8 16.5M16 7.5l4.5 4.5-4.5 4.5M13.6 5.5l-3.2 13",
  load_balancer: `${circle(12, 5.2, 2)}${circle(5.2, 18.6, 2)}${circle(12, 18.6, 2)}${circle(18.8, 18.6, 2)}M12 7.2v9.4M5.2 16.6v-2.4a2 2 0 0 1 2-2h9.6a2 2 0 0 1 2 2v2.4`,
  target_group: `${circle(12, 12, 8.5)}${circle(12, 12, 4.6)}${circle(12, 12, 0.8)}`,
  route53_zone: "M12 3v18M6 5.5h10.5l2.5 2.7-2.5 2.8H6z",
  ec2_instance: `${box(4, 4.5, 16, 6.5)}${box(4, 13, 16, 6.5)}M7.6 7.8h.01M7.6 16.3h.01M11 7.8h5.5M11 16.3h5.5`,
  lambda_function: "M7.5 4.5h2.2c.9 0 1.6.5 1.9 1.3l4.9 12.4c.3.8 1 1.3 1.9 1.3h.6M11.7 9.2 6.6 19.5",
  ecs_cluster: `${HEXAGON}M4.6 7.8 12 12l7.4-4.2M12 12v8.6`,
  ecs_service: `${HEXAGON}M4.6 7.8 12 12l7.4-4.2M12 12v8.6`,
  eks_cluster: `${HEXAGON}${circle(12, 12, 3)}M12 9V3.4M12 20.6V15`,
  sqs_queue: `${box(3, 7.5, 4.8, 9, 1.2)}${box(9.6, 7.5, 4.8, 9, 1.2)}${box(16.2, 7.5, 4.8, 9, 1.2)}`,
  sns_topic: `${circle(6, 12, 2.2)}M10.6 7.6a6.2 6.2 0 0 1 0 8.8M14.4 4.8a10.2 10.2 0 0 1 0 14.4`,
  event_bus: `M3 12h18M7 12V7.6M12 12v4.4M17 12V7.6${circle(7, 5.8, 1.8)}${circle(12, 18.2, 1.8)}${circle(17, 5.8, 1.8)}`,
  event_rule: "M4.5 5h15L14 12.2v5.3L10 19.5v-7.3z",
  state_machine: `${box(8.6, 3.5, 6.8, 5)}${box(3.2, 15.5, 6.8, 5)}${box(14, 15.5, 6.8, 5)}M12 8.5V12M6.6 15.5V14a2 2 0 0 1 2-2h6.8a2 2 0 0 1 2 2v1.5`,
  kinesis_stream: "M3.5 7.5c2.8-2.4 5.7-2.4 8.5 0s5.7 2.4 8.5 0M3.5 12.5c2.8-2.4 5.7-2.4 8.5 0s5.7 2.4 8.5 0M3.5 17.5c2.8-2.4 5.7-2.4 8.5 0s5.7 2.4 8.5 0",
  rds_instance: DRUM,
  rds_cluster: DRUM,
  dynamo_table: `${box(3.5, 4.5, 17, 15, 2)}M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10`,
  s3_bucket: "M4.8 6.4c0 1.4 3.2 2.5 7.2 2.5s7.2-1.1 7.2-2.5S16 3.9 12 3.9 4.8 5 4.8 6.4zM4.8 6.4l1.9 12.2c.2 1.1 2.4 1.9 5.3 1.9s5.1-.8 5.3-1.9l1.9-12.2",
  elasti_cache: "M13.2 3.2 5.5 13.4H12l-1.2 7.4 7.7-10.2H12z",
  iam_role: `${circle(12, 8.2, 3.8)}M4.8 20.2c.7-3.7 3.5-5.7 7.2-5.7s6.5 2 7.2 5.7`,
  iam_policy: `${SHIELD}M8.8 11.8l2.3 2.3 4.2-4.4`,
  secret: `${box(5, 10.5, 14, 9.8, 2)}M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5M12 14.4v2`,
  ssm_parameter: `M3.5 8h9.3M17.2 8h3.3M3.5 16h3.3M11.2 16h9.3${circle(15, 8, 2.2)}${circle(9, 16, 2.2)}`,
  kms_key: `${circle(8.2, 15.8, 4.2)}M11.2 12.8l8.3-8.3M15.4 8.6l2.8 2.8`,
  internet: GLOBE,
  external_endpoint: "M13.5 4.5h6v6M19.5 4.5 11 13M17.5 14v3.8a1.7 1.7 0 0 1-1.7 1.7H6.2a1.7 1.7 0 0 1-1.7-1.7V8.2a1.7 1.7 0 0 1 1.7-1.7H10",
  "AWS::EC2::EIP": `${circle(12, 10, 2.4)}M12 21s6.6-5.6 6.6-11a6.6 6.6 0 0 0-13.2 0c0 5.4 6.6 11 6.6 11z`,
  "AWS::OpenSearchService::Domain": `${circle(10.5, 10.5, 6.2)}M15.2 15.2l5 5`,
};

const COMPONENT = `${box(4.5, 4.5, 15, 15, 3)}${circle(12, 12, 2.4)}`;

export const iconOf = (kind: ArchNode["kind"]): string => KIND_ICONS[kind.type] ?? KIND_ICONS[kind.name ?? ""] ?? COMPONENT;


/** The app's own controls. */
export const UI_ICONS = {
  account: "M9 4.5 3.5 6.8v12.7L9 17.2l6 2.3 5.5-2.3V4.5L15 6.8zM9 4.5v12.7M15 6.8v12.7",
  design: "M4.5 19.5l1-4.2L15.8 5a2.2 2.2 0 0 1 3.2 3.2L8.7 18.5zM13.8 7l3.2 3.2",
  app: "M12 3.8 20 8l-8 4.2L4 8zM4 12l8 4.2 8-4.2M4 16l8 4.2 8-4.2",
  request: GLOBE,
  unused: "M4 4.8h16v4H4zM5.4 8.8v9a1.6 1.6 0 0 0 1.6 1.6h10a1.6 1.6 0 0 0 1.6-1.6v-9M9.8 12.6h4.4",
  arrival: "M12 3.8v10.4M7.8 10.2l4.2 4.2 4.2-4.2M4.5 15.5v2.7a1.8 1.8 0 0 0 1.8 1.8h11.4a1.8 1.8 0 0 0 1.8-1.8v-2.7",
  clock: `${circle(12, 12, 8.5)}M12 7.2V12l3.2 2`,
  find: `${circle(10.5, 10.5, 6.2)}M15.2 15.2l5 5`,
  close: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  back: "M14.5 5.5 8 12l6.5 6.5",
  out: "M9 6h9v9M18 6 7 17",
  forward: "M9.5 5.5 16 12l-6.5 6.5",
  before: "M5.5 14.5 12 8l6.5 6.5",
  after: "M5.5 9.5 12 16l6.5-6.5",
  undo: "M8.5 5 4 9.5 8.5 14M4 9.5h9.8a5.2 5.2 0 0 1 0 10.4H9",
  redo: "M15.5 5 20 9.5 15.5 14M20 9.5h-9.8a5.2 5.2 0 0 0 0 10.4H15",
  closer: "M12 5v14M5 12h14",
  further: "M5 12h14",
  frame: "M4 9V5.8A1.8 1.8 0 0 1 5.8 4H9M15 4h3.2A1.8 1.8 0 0 1 20 5.8V9M20 15v3.2a1.8 1.8 0 0 1-1.8 1.8H15M9 20H5.8A1.8 1.8 0 0 1 4 18.2V15",
  alert: "M12 4 21 19.5H3zM12 10v4.2M12 16.9v.01",
  save: "M12 3.8v10.4M7.8 10.2l4.2 4.2 4.2-4.2M4.5 19.8h15",
} as const;

export type UiIcon = keyof typeof UI_ICONS;
