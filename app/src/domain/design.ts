// Drawing a serverless service to get the code that deploys it (spec 0008). What a design may
// hold mirrors sprawlr-iac's design.rs, so the panel refuses what the generator would refuse,
// with the same words: crates/sprawlr-iac/tests/design-checks.json holds the cases both answer.
// A design is drawn by the same canvas as an account: designSnapshot.
import { inEnv, permissionOnly, type Index } from "./graph";
import { displayName, layerOf } from "./vocabulary";
import type { ArchEdge, ArchNode, EdgeKind, Snapshot } from "./types";

export type DesignKind = "http_api" | "lambda_function" | "sqs_queue" | "sns_topic" | "event_bus" | "dynamo_table" | "s3_bucket";
export type DesignVerb = "routes_to" | "invokes" | "reads" | "writes" | "publishes" | "delivers_to";

export interface DesignComponent {
  id: string;
  kind: DesignKind;
  name: string;
}

export interface DesignConnection {
  from: string;
  to: string;
  verb: DesignVerb;
}

export interface Design {
  name: string;
  region: string;
  components: DesignComponent[];
  connections: DesignConnection[];
}

export const DESIGN_KINDS: readonly { kind: DesignKind; label: string }[] = [
  { kind: "http_api", label: "API Gateway (HTTP)" },
  { kind: "lambda_function", label: "Lambda function" },
  { kind: "sqs_queue", label: "SQS queue" },
  { kind: "sns_topic", label: "SNS topic" },
  { kind: "event_bus", label: "EventBridge event bus" },
  { kind: "dynamo_table", label: "DynamoDB table" },
  { kind: "s3_bucket", label: "S3 bucket" },
];

export const DESIGN_VERB: Record<DesignVerb, string> = {
  routes_to: "routes to",
  invokes: "invokes",
  reads: "reads",
  writes: "writes",
  publishes: "publishes to",
  delivers_to: "delivers to",
};

const ALLOWED: Record<DesignKind, Partial<Record<DesignKind, DesignVerb[]>>> = {
  http_api: { lambda_function: ["routes_to"] },
  lambda_function: {
    lambda_function: ["invokes"],
    dynamo_table: ["reads", "writes"],
    s3_bucket: ["reads", "writes"],
    sqs_queue: ["publishes"],
    sns_topic: ["publishes"],
    event_bus: ["publishes"],
  },
  sqs_queue: { lambda_function: ["delivers_to"] },
  sns_topic: { lambda_function: ["delivers_to"], sqs_queue: ["delivers_to"] },
  event_bus: { lambda_function: ["delivers_to"] },
  dynamo_table: {},
  s3_bucket: {},
};

const MESSAGING = "A queue delivers to a function; a topic to a function or a queue; a bus to a function.";
const STORES = "Tables and buckets are read and written by functions; they start nothing here.";
const REFUSAL: Record<DesignKind, string> = {
  http_api: "An API routes requests to a Lambda function.",
  lambda_function: "A function invokes functions, reads and writes tables and buckets, and publishes to queues, topics and buses.",
  sqs_queue: MESSAGING,
  sns_topic: MESSAGING,
  event_bus: MESSAGING,
  dynamo_table: STORES,
  s3_bucket: STORES,
};

/** The ways `from` may talk to `to` that the code can be written for. */
export const verbsFor = (from: DesignKind, to: DesignKind): DesignVerb[] => ALLOWED[from][to] ?? [];

/** What a kind of component connects to, in a sentence. */
export const connectsTo = (kind: DesignKind): string => REFUSAL[kind];

/** Why `from` can't connect to `to`, or null when it can. */
export const refusal = (from: DesignKind, to: DesignKind): string | null => (verbsFor(from, to).length ? null : REFUSAL[from]);

const fitsName = (name: string, min: number) => name.length >= min && name.length <= 64 && /^[A-Za-z][A-Za-z0-9_-]*$/.test(name);

function nameRule(kind: DesignKind, name: string): string | null {
  const min = kind === "dynamo_table" ? 3 : 1;
  return fitsName(name, min) ? null : `"${name}" can't be a component's name: use ${min} to 64 letters, digits, hyphens or underscores, starting with a letter.`;
}

/** `orders-api` and `orders_api` are the same name in the code. */
const sameName = (name: string) => name.toLowerCase().replace(/_/g, "-");

/** A name as it is typed: AWS names have no spaces, so a space becomes a hyphen. */
export const typedName = (text: string) => text.replace(/\s/g, "-");

/**
 * What a component can still connect to, and the ways it can, in the drawing's order: never a
 * connection that would make the design one the generator refuses (a loop, a second route).
 */
export function targetsFor(d: Design, from: string): { id: string; verbs: DesignVerb[] }[] {
  const a = d.components.find((c) => c.id === from);
  if (!a) return [];
  // Only what the connections would break counts: a name still being typed mustn't let a loop through.
  const before = connectionProblem(d);
  const keeps = (to: string, v: DesignVerb) => {
    const after = connectionProblem(connect(d, a.id, to, v));
    return after === null || after === before;
  };
  return d.components.flatMap((b) => {
    if (b.id === a.id) return [];
    const verbs = verbsFor(a.kind, b.kind).filter((v) => !d.connections.some((l) => l.from === a.id && l.to === b.id && l.verb === v) && keeps(b.id, v));
    return verbs.length ? [{ id: b.id, verbs }] : [];
  });
}

/** What is wrong with naming a component `name` in this design (`except`: the one being renamed). */
export function nameProblem(d: Design, kind: DesignKind, name: string, except?: string): string | null {
  const rule = nameRule(kind, name);
  if (rule) return rule;
  const taken = d.components.some((c) => c.id !== except && sameName(c.name) === sameName(name));
  return taken ? `${name} is already in the design: each component needs its own name.` : null;
}

const isRegion = (r: string) => /^[a-z]{2}(-[a-z]+)+-\d{1,3}$/.test(r);

/** The functions drawn publishing to a bus, by id. */
const publishersOf = (d: Design, bus: string) => d.connections.filter((p) => p.to === bus && p.verb === "publishes").map((p) => p.from);
const nameIn = (d: Design, id: string) => d.components.find((c) => c.id === id)?.name ?? "";

/** What the generator would refuse, in its words; null when the design can become code. */
export function checkDesign(d: Design): string | null {
  if (!fitsName(d.name, 1)) return "Name the design with a letter first, then letters, digits, hyphens or underscores, up to 64: its stack and files are named after it.";
  if (!isRegion(d.region)) return `${d.region} is not an AWS region (us-east-1, eu-west-1…).`;
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const c of d.components) {
    if (ids.has(c.id)) return `Two components share the id ${c.id}: each needs its own.`;
    ids.add(c.id);
    const rule = nameRule(c.kind, c.name);
    if (rule) return rule;
    if (names.has(sameName(c.name))) return `Two components are named ${c.name}: each needs its own name.`;
    names.add(sameName(c.name));
  }
  return connectionProblem(d);
}

/** What the generator would refuse in the connections alone: what they join, how, twice, in a loop. */
function connectionProblem(d: Design): string | null {
  const kind = (id: string) => d.components.find((c) => c.id === id)?.kind;
  const drawn = new Set<string>();
  const routes = new Set<string>();
  for (const l of d.connections) {
    const from = kind(l.from);
    const to = kind(l.to);
    if (!from || !to) return "A connection joins a component that isn't in the design.";
    if (l.from === l.to) return "A component can't connect to itself.";
    if (!verbsFor(from, to).includes(l.verb)) return REFUSAL[from];
    const key = `${l.from} ${l.to} ${l.verb}`;
    if (drawn.has(key)) return "The same connection is drawn twice.";
    drawn.add(key);
    if (from === "http_api") {
      if (routes.has(l.from)) return "An API routes to one function here: every route goes to it.";
      routes.add(l.from);
    }
    const publishers = from === "event_bus" ? publishersOf(d, l.from) : [];
    if (publishers.length === 1 && publishers[0] === l.to)
      return `${nameIn(d, l.to)} is the only one publishing to ${nameIn(d, l.from)}, which delivers to it: it would take its own events, again and again. Have the bus deliver to another function.`;
  }
  const cycle = endless(d);
  if (cycle) {
    const names = cycle.slice(0, -1);
    return names.length === 1
      ? `${names[0]} would invoke itself without end: what it sends comes back to it. Remove one of those connections.`
      : `${listed(names)} would invoke each other without end: ${cycle.join(" → ")}. Remove one of those connections.`;
  }
  return null;
}

const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

const deliveries = (d: Design, from: string) => d.connections.filter((l) => l.from === from && l.verb === "delivers_to").map((l) => l.to);

/**
 * The first cycle of functions whose work would come back to them without end, by name, in the
 * drawing's order: what a function invokes, and what it sends to a queue, topic or bus, reaches
 * the functions they deliver to (a bus never hands a function back its own events).
 */
function endless(d: Design): string[] | null {
  const kind = (id: string) => d.components.find((c) => c.id === id)?.kind;
  // What a queue, topic or bus hands work to: functions, and the functions of the queues it feeds.
  const deliveredFrom = (m: string) =>
    deliveries(d, m)
      .flatMap((to) => (kind(to) === "sqs_queue" ? deliveries(d, to) : [to]))
      .filter((to) => kind(to) === "lambda_function");
  const functions = d.components.filter((c) => c.kind === "lambda_function").map((c) => c.id);
  const next = new Map(
    functions.map((f) => [
      f,
      functions.filter((g) =>
        d.connections.some(
          (l) =>
            l.from === f &&
            ((l.verb === "invokes" && l.to === g) || (l.verb === "publishes" && !(kind(l.to) === "event_bus" && f === g) && deliveredFrom(l.to).includes(g))),
        ),
      ),
    ]),
  );
  const done = new Set<string>();
  const walk = (f: string, stack: string[]): string[] | null => {
    const at = stack.indexOf(f);
    if (at >= 0) return [...stack.slice(at), f];
    if (done.has(f)) return null;
    done.add(f);
    stack.push(f);
    for (const g of next.get(f) ?? []) {
      const found = walk(g, stack);
      if (found) return found;
    }
    stack.pop();
    return null;
  };
  for (const f of functions) {
    const cycle = walk(f, []);
    if (cycle) return cycle.map((id) => nameIn(d, id));
  }
  return null;
}

/** The name the files are written under (`orders`), as sprawlr-iac's `slug` makes it. */
export const designSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";

export const emptyDesign = (region: string, name = "my-service"): Design => ({ name, region, components: [], connections: [] });

export function addComponent(d: Design, kind: DesignKind, name: string): Design {
  const next = Math.max(0, ...d.components.map((c) => Number(c.id.slice(1)) || 0)) + 1;
  return { ...d, components: [...d.components, { id: `c${next}`, kind, name }] };
}

export function renameComponent(d: Design, id: string, name: string): Design {
  return { ...d, components: d.components.map((c) => (c.id === id ? { ...c, name } : c)) };
}

export function removeComponent(d: Design, id: string): Design {
  return { ...d, components: d.components.filter((c) => c.id !== id), connections: d.connections.filter((l) => l.from !== id && l.to !== id) };
}

export function connect(d: Design, from: string, to: string, verb: DesignVerb): Design {
  const exists = d.connections.some((l) => l.from === from && l.to === to && l.verb === verb);
  return exists ? d : { ...d, connections: [...d.connections, { from, to, verb }] };
}

export function disconnect(d: Design, at: number): Design {
  return { ...d, connections: d.connections.filter((_, i) => i !== at) };
}

const SNAPSHOT_KIND: Record<DesignKind, string> = {
  http_api: "api_gateway",
  lambda_function: "lambda_function",
  sqs_queue: "sqs_queue",
  sns_topic: "sns_topic",
  event_bus: "event_bus",
  dynamo_table: "dynamo_table",
  s3_bucket: "s3_bucket",
};

const INTERNET = "internet";

function node(id: string, type: string, name: string, region: string | null): ArchNode {
  return { id, kind: { type }, name, account: null, region, parent: null, aliases: [], app: null, env: null, tags: {}, attrs: null, health: "unknown" };
}

function edge(from: string, to: string, kind: EdgeKind): ArchEdge {
  return { from, to, kind, evidence: [{ kind: "declared", source: "design", detail: null, seen_at: "" }] };
}

/** How an account would record a drawn connection: a queue's consumer reads it, a subscriber subscribes. */
function recorded(d: Design, l: DesignConnection): ArchEdge {
  if (l.verb !== "delivers_to") return edge(l.from, l.to, l.verb);
  const queue = d.components.find((c) => c.id === l.from)?.kind === "sqs_queue";
  return edge(l.to, l.from, queue ? "reads" : "subscribes");
}

/** The design as a snapshot, so the canvas draws it the way it draws an account. */
export function designSnapshot(d: Design): Snapshot {
  const apis = d.components.filter((c) => c.kind === "http_api");
  return {
    taken_at: "",
    nodes: [
      ...(apis.length ? [node(INTERNET, "internet", "Internet", null)] : []),
      ...d.components.map((c) => node(c.id, SNAPSHOT_KIND[c.kind], c.name, d.region)),
    ],
    edges: [...apis.map((a) => edge(INTERNET, a.id, "routes_to")), ...d.connections.map((l) => recorded(d, l))],
  };
}

const FROM_SNAPSHOT: Record<string, DesignKind> = Object.fromEntries(Object.entries(SNAPSHOT_KIND).map(([k, v]) => [v, k as DesignKind]));

/** What a design can hold: its kinds, and of APIs only HTTP ones (REST and WebSocket APIs are other resources). */
const designable = (n: ArchNode) =>
  n.kind.type in FROM_SNAPSHOT && (n.kind.type !== "api_gateway" || (n.attrs as { protocol?: string } | null)?.protocol === "HTTP");

/** A connection of the account as a design draws it, if the code can be written for it. */
function asDrawn(e: ArchEdge, kindOf: (id: string) => DesignKind): DesignConnection | null {
  const [from, to] = [kindOf(e.from), kindOf(e.to)];
  const c: DesignConnection | null =
    e.kind === "subscribes" || (e.kind === "reads" && to === "sqs_queue") ? { from: e.to, to: e.from, verb: "delivers_to" }
    : from === "http_api" && (e.kind === "invokes" || e.kind === "routes_to") ? { from: e.from, to: e.to, verb: "routes_to" }
    : e.kind === "invokes" || e.kind === "reads" || e.kind === "writes" || e.kind === "publishes" ? { from: e.from, to: e.to, verb: e.kind }
    : null;
  return c && c.from !== c.to && verbsFor(kindOf(c.from), kindOf(c.to)).includes(c.verb) ? c : null;
}

/** A name AWS takes, close to the one the resource has. */
function usable(name: string, kind: DesignKind, taken: Set<string>): string {
  const base = name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^[^A-Za-z]+/, "").slice(0, 60).replace(/-+$/, "");
  const fallback = kind.replace(/_/g, "-");
  let out = base.length >= (kind === "dynamo_table" ? 3 : 1) ? base : fallback;
  for (let n = 2; taken.has(sameName(out)); n++) out = `${base || fallback}-${n}`;
  taken.add(sameName(out));
  return out;
}

/** An app's serverless parts, what they talk to of the same kinds, and the connections between them. */
export function designFrom(ix: Index, app: string, env: string | null): Design {
  const drawable = (n: ArchNode | undefined): n is ArchNode => !!n && designable(n) && inEnv(n, env);
  const members = ix.snap.nodes.filter((n) => n.app?.value === app && drawable(n));
  const picked = new Map(members.map((n) => [n.id, n]));
  for (const n of members)
    for (const e of [...(ix.out.get(n.id) ?? []), ...(ix.inc.get(n.id) ?? [])]) {
      const other = ix.byId.get(e.from === n.id ? e.to : e.from);
      if (!permissionOnly(e) && drawable(other)) picked.set(other.id, other);
    }

  const taken = new Set<string>();
  const ids = new Map<string, string>();
  const components = [...picked.values()].map((n, i) => {
    const kind = FROM_SNAPSHOT[n.kind.type];
    ids.set(n.id, `c${i + 1}`);
    return { id: `c${i + 1}`, kind, name: usable(displayName(n), kind, taken) };
  });
  const kindOf = (id: string) => FROM_SNAPSHOT[ix.byId.get(id)!.kind.type];

  const connections: DesignConnection[] = [];
  const routed = new Set<string>();
  for (const e of ix.snap.edges) {
    if (!picked.has(e.from) || !picked.has(e.to) || permissionOnly(e)) continue;
    const c = asDrawn(e, kindOf);
    if (!c) continue;
    const drawn = { from: ids.get(c.from)!, to: ids.get(c.to)!, verb: c.verb };
    if (connections.some((o) => o.from === drawn.from && o.to === drawn.to && o.verb === drawn.verb)) continue;
    if (drawn.verb === "routes_to") {
      if (routed.has(drawn.from)) continue;
      routed.add(drawn.from);
    }
    connections.push(drawn);
  }

  const regions = members.map((n) => n.region).filter((r): r is string => !!r);
  const region = regions.sort((a, b) => regions.filter((r) => r === b).length - regions.filter((r) => r === a).length)[0] ?? "us-east-1";
  return { name: app, region, components, connections };
}

/** An app's parts a design can't hold (they need a network, or can't be drawn yet), by name. */
export function leftOutOf(ix: Index, app: string, env: string | null): string[] {
  return ix.snap.nodes
    .filter((n) => n.app?.value === app && inEnv(n, env) && !designable(n) && !["identity", "network", "scope"].includes(layerOf(n)))
    .map(displayName);
}

const KINDS = new Set<string>(DESIGN_KINDS.map((k) => k.kind));
const VERBS = new Set<string>(Object.keys(DESIGN_VERB));
const isText = (v: unknown): v is string => typeof v === "string";

/** A design kept or downloaded earlier, or null if the text isn't one. */
export function parseDesign(text: string): Design | null {
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (!isText(v.name) || !isText(v.region) || !Array.isArray(v.components) || !Array.isArray(v.connections)) return null;
    const components = v.components as Record<string, unknown>[];
    const connections = v.connections as Record<string, unknown>[];
    if (!components.every((c) => isText(c.id) && isText(c.name) && KINDS.has(c.kind as string))) return null;
    if (!connections.every((l) => isText(l.from) && isText(l.to) && VERBS.has(l.verb as string))) return null;
    return {
      name: v.name,
      region: v.region,
      components: components.map((c) => ({ id: c.id as string, kind: c.kind as DesignKind, name: c.name as string })),
      connections: connections.map((l) => ({ from: l.from as string, to: l.to as string, verb: l.verb as DesignVerb })),
    };
  } catch {
    return null;
  }
}
