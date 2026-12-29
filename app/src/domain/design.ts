// Drawing a serverless service to get the code that deploys it (spec 0008). What a design may
// hold mirrors sprawlr-iac's design.rs, so the panel refuses what the generator would refuse,
// with the same words: crates/sprawlr-iac/tests/design-checks.json holds the cases both answer.
// A design is drawn by the same canvas as an account: designSnapshot.
import { inEnv, permissionOnly, vpcOf, type Index } from "./graph";
import { otherRuntime, readSettings, drawnSettings, settingsProblem, variablesOf, withoutBlanks, type DesignSettings } from "./designSettings";
import { SETUP_KINDS, displayName, kindInfo, layerOf, pluralOf } from "./vocabulary";
import type { ArchEdge, ArchNode, EdgeKind, Snapshot } from "./types";

export type DesignKind = "http_api" | "lambda_function" | "sqs_queue" | "sns_topic" | "event_bus" | "dynamo_table" | "s3_bucket";
export type DesignVerb = "routes_to" | "invokes" | "reads" | "writes" | "publishes" | "delivers_to";

export interface DesignComponent {
  id: string;
  kind: DesignKind;
  name: string;
  /** What it says beyond its name; the generator decides the rest. */
  settings?: DesignSettings;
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

/** How a connection reads: a function publishes to a topic or a bus, and sends to a queue, as SQS says. */
export const verbPhrase = (v: DesignVerb, to: DesignKind) => (v === "publishes" && to === "sqs_queue" ? "sends to" : DESIGN_VERB[v]);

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
  lambda_function: "A function invokes functions, reads and writes tables and buckets, sends to queues, and publishes to topics and buses.",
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
  return allowedIn(waysFrom(d, from));
}

/**
 * The components that could still connect to `to`, and how: what calls a component just added is
 * usually drawn already, so its card offers that as well as what it calls.
 */
export function sourcesFor(d: Design, to: string): { id: string; verbs: DesignVerb[] }[] {
  return allowedIn(waysTo(d, to));
}

/**
 * The components of a kind `from` could connect to that a rule keeps out (a loop, a second route
 * from an API), with the rule in words. Kinds it never connects to aren't listed: `connectsTo` says those.
 */
export function refusedTargets(d: Design, from: string): { id: string; why: string }[] {
  return refusedIn(waysFrom(d, from));
}

/** The components of a kind that could connect to `to` that a rule keeps out, with the rule in words. */
export function refusedSources(d: Design, to: string): { id: string; why: string }[] {
  return refusedIn(waysTo(d, to));
}

export interface ConnectionChoice {
  key: string;
  from: string;
  to: string;
  verb: DesignVerb;
  /** Into the component the choices are for, or out of it. */
  way: "in" | "out";
  /** "orders-api routes to create-order": the sentence the drawing will read. */
  text: string;
}

/** Kinds that hand work on: one with nothing to deliver to yet is waiting for its consumer. */
const HANDS_ON: DesignKind[] = ["sqs_queue", "sns_topic", "event_bus"];

/**
 * Every connection still open to or from a component, one sentence each, the likeliest first: a
 * queue, topic or bus still waiting for a consumer, then the component added last (a service is
 * drawn in the order it runs), what comes in before what goes out, and the first writer of a store
 * before a reader.
 */
export function connectionChoices(d: Design, id: string): ConnectionChoice[] {
  const name = (x: string) => d.components.find((c) => c.id === x)?.name ?? x;
  const kind = (x: string) => d.components.find((c) => c.id === x)!.kind;
  const way = (from: string, to: string, verb: DesignVerb, w: "in" | "out"): ConnectionChoice => ({
    key: `${from}>${to}|${verb}`,
    from,
    to,
    verb,
    way: w,
    text: `${name(from)} ${verbPhrase(verb, kind(to))} ${name(to)}`,
  });
  const added = (x: string) => d.components.findIndex((c) => c.id === x);
  const waiting = (x: string) => HANDS_ON.includes(kind(x)) && !d.connections.some((l) => l.from === x);
  const written = (x: string) => d.connections.some((l) => l.to === x && l.verb === "writes");
  const rank = (c: ConnectionChoice) => {
    const other = c.way === "in" ? c.from : c.to;
    return [c.way === "in" && waiting(other) ? 0 : 1, -added(other), c.way === "in" ? 0 : 1, c.verb === "reads" && !written(c.to) ? 1 : 0];
  };
  const ranked = [
    ...sourcesFor(d, id).flatMap((s) => s.verbs.map((v) => way(s.id, id, v, "in"))),
    ...targetsFor(d, id).flatMap((t) => t.verbs.map((v) => way(id, t.id, v, "out"))),
  ].map((c) => ({ c, r: rank(c) }));
  // Ties keep the drawing's order: reads before writes, as `ALLOWED` lists them.
  return ranked.sort((a, b) => a.r.map((v, i) => v - b.r[i]).find((v) => v !== 0) ?? 0).map((x) => x.c);
}

/**
 * What dragging component `a` onto `b` draws: the likeliest of the ways left to connect them, from
 * the one dragged when it can be, or why there is none.
 */
export function joining(d: Design, a: string, b: string): { choice: ConnectionChoice | null; why: string | null } {
  // The internet has a tile, and is no component of the drawing.
  if (![a, b].every((id) => d.components.some((c) => c.id === id))) return { choice: null, why: null };
  const ways = connectionChoices(d, a).filter((c) => c.from === b || c.to === b);
  const choice = ways.find((c) => c.way === "out") ?? ways[0] ?? null;
  if (choice) return { choice, why: null };
  if (d.connections.some((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a))) return { choice, why: `${nameIn(d, a)} and ${nameIn(d, b)} are already connected.` };
  const rule = [...refusedTargets(d, a), ...refusedSources(d, a)].find((r) => r.id === b)?.why;
  return { choice, why: rule ?? connectsTo(d.components.find((c) => c.id === a)!.kind) };
}

/** What the drawing leaves on its own, which the code would create all the same; null when nothing is. The one being set up isn't told yet. */
export function looseSaid(d: Design, open: string | null = null): string | null {
  if (d.components.length < 2) return null;
  const loose = d.components.filter((c) => c.id !== open && !d.connections.some((l) => l.from === c.id || l.to === c.id)).map((c) => c.name);
  if (!loose.length) return null;
  const one = loose.length === 1;
  return `${listed(loose)} ${one ? "isn't" : "aren't"} connected to anything yet: the code creates ${one ? "it" : "them"}, and nothing uses ${one ? "it" : "them"}.`;
}

/** The APIs of the drawing anyone on the internet can call, in a sentence; null when none answers yet. */
export function openSaid(d: Design): string | null {
  const open = d.components.filter((c) => c.kind === "http_api" && d.connections.some((l) => l.from === c.id)).map((c) => c.name);
  return open.length ? `Anyone with the URL of ${listed(open)} can call ${open.length === 1 ? "it" : "them"} once deployed. The README says how to limit that.` : null;
}

/** What a function sends to and nothing takes from, in a sentence; null when there is none. */
export function unheardSaid(d: Design): string | null {
  const unheard = d.components.filter((c) => HANDS_ON.includes(c.kind) && d.connections.some((l) => l.to === c.id) && !d.connections.some((l) => l.from === c.id)).map((c) => c.name);
  return unheard.length ? `Nothing takes what ${listed(unheard)} ${unheard.length === 1 ? "gets" : "get"} yet: draw what does, or it goes nowhere.` : null;
}

/** API Gateway's own limit for an HTTP API: past it the caller gets an error, whatever the function goes on doing. */
const API_WAITS_S = 30;

/** The functions an API stops waiting for before they are done, in a sentence; null when none may take that long. */
export function slowSaid(d: Design): string | null {
  const apis = new Set(d.components.filter((c) => c.kind === "http_api").map((c) => c.id));
  const slow = d.components
    .filter((c) => (c.settings?.timeout_s ?? 0) > API_WAITS_S && d.connections.some((l) => l.to === c.id && apis.has(l.from)))
    .map((c) => c.name);
  return slow.length ? `An API waits ${API_WAITS_S} seconds at most: past that, whoever calls ${listed(slow)} gets an error, whatever ${slow.length === 1 ? "its" : "their"} timeout.` : null;
}

/** What to know of a drawing before its code is used, a sentence each. `open` is the component being set up. */
export const noticesOf = (d: Design, open: string | null = null): string[] => [looseSaid(d, open), unheardSaid(d), slowSaid(d), openSaid(d)].filter((said) => said !== null);

interface Ways {
  id: string;
  allowed: DesignVerb[];
  why: string | null;
}

const allowedIn = (ways: Ways[]) => ways.flatMap((w) => (w.allowed.length ? [{ id: w.id, verbs: w.allowed }] : []));
const refusedIn = (ways: Ways[]) => ways.flatMap((w) => (!w.allowed.length && w.why ? [{ id: w.id, why: w.why.replace(UNDO_A_LOOP, "") }] : []));

/** For each other component: the ways still open from `from` to it, and why the others would break the design. */
function waysFrom(d: Design, from: string): Ways[] {
  const a = d.components.find((c) => c.id === from);
  if (!a) return [];
  const before = connectionProblem(d);
  return d.components.flatMap((b) => waysBetween(d, a, b, before));
}

/** For each other component: the ways still open from it to `to`, and why the others would break the design. */
function waysTo(d: Design, to: string): Ways[] {
  const b = d.components.find((c) => c.id === to);
  if (!b) return [];
  const before = connectionProblem(d);
  return d.components.flatMap((a) => waysBetween(d, a, b, before).map((w) => ({ ...w, id: a.id })));
}

/** The ways `a` can still connect to `b` (as `b`'s id), or nothing when its kind never does or all are drawn. */
function waysBetween(d: Design, a: DesignComponent, b: DesignComponent, before: string | null): Ways[] {
  if (a.id === b.id) return [];
  const open = verbsFor(a.kind, b.kind).filter((v) => !d.connections.some((l) => l.from === a.id && l.to === b.id && l.verb === v));
  if (!open.length) return [];
  // Only what the connection would break counts: a name still being typed mustn't let a loop through.
  const problem = (v: DesignVerb) => {
    const after = connectionProblem(connect(d, a.id, b.id, v));
    return after === null || after === before ? null : after;
  };
  const problems = open.map((v) => ({ v, why: problem(v) }));
  return [{ id: b.id, allowed: problems.filter((x) => !x.why).map((x) => x.v), why: problems.find((x) => x.why)?.why ?? null }];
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
    const settings = settingsProblem(c.name, c.settings);
    if (settings) return settings;
  }
  return connectionProblem(d);
}

/** What a drawn loop asks for. A refused connection isn't drawn, so its refusal stops before it. */
const UNDO_A_LOOP = " Remove one of those connections.";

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
      ? `${names[0]} would invoke itself without end: what it sends comes back to it.${UNDO_A_LOOP}`
      : `${listed(names)} would invoke each other without end: ${cycle.join(" → ")}.${UNDO_A_LOOP}`;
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

/** What a component is called until it is named: what it is. */
const PLAIN_NAME: Record<DesignKind, string> = {
  http_api: "api",
  lambda_function: "function",
  sqs_queue: "queue",
  sns_topic: "topic",
  event_bus: "bus",
  dynamo_table: "table",
  s3_bucket: "bucket",
};

/**
 * A component dropped on the diagram, named after its kind until it is given a name. Dropped onto
 * another, it is connected to it the likeliest way, which is said ("create-order writes it").
 */
export function dropComponent(d: Design, kind: DesignKind, onto: string | null): { design: Design; id: string; said: string | null } {
  const plain = PLAIN_NAME[kind];
  let name = plain;
  for (let n = 2; nameProblem(d, kind, name); n++) name = `${plain}-${n}`;
  const added = addComponent(d, kind, name);
  const id = added.components[added.components.length - 1].id;
  const choice = onto ? joining(added, onto, id).choice : null;
  // It has no name to say yet.
  const said = choice && `${choice.from === id ? "it" : nameIn(d, choice.from)} ${verbPhrase(choice.verb, choice.to === id ? kind : d.components.find((c) => c.id === choice.to)!.kind)} ${choice.to === id ? "it" : nameIn(d, choice.to)}`;
  return { design: choice ? connect(added, choice.from, choice.to, choice.verb) : added, id, said };
}

export function renameComponent(d: Design, id: string, name: string): Design {
  return { ...d, components: d.components.map((c) => (c.id === id ? { ...c, name } : c)) };
}

/** Changes some of what a component says beyond its name. */
export function configure(d: Design, id: string, change: DesignSettings): Design {
  return {
    ...d,
    components: d.components.map(({ settings, ...c }) => {
      const next = c.id === id ? withoutBlanks({ ...settings, ...change }) : settings;
      return next ? { ...c, settings: next } : c;
    }),
  };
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

/** What the account calls each kind a design draws. */
export const SNAPSHOT_KIND: Record<DesignKind, string> = {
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

/** What an app's parts talk to, as configured or seen (what only IAM allows is not how they talk). */
const talkedTo = (ix: Index, members: ArchNode[]) =>
  members.flatMap((n) =>
    [...(ix.out.get(n.id) ?? []), ...(ix.inc.get(n.id) ?? [])]
      .filter((e) => !permissionOnly(e) && !SETUP_KINDS.has(e.kind))
      .flatMap((e) => {
        const other = ix.byId.get(e.from === n.id ? e.to : e.from);
        return other ? [{ member: n, other, edge: e }] : [];
      }),
  );

/** The account's components a drawing of an app holds: its own, and what they talk to that a design can draw. */
function pickedFor(ix: Index, app: string, env: string | null): Map<string, ArchNode> {
  const members = designableMembers(ix, app, env);
  const picked = new Map(members.map((n) => [n.id, n]));
  for (const { other } of talkedTo(ix, members)) if (designable(other) && inEnv(other, env)) picked.set(other.id, other);
  return picked;
}

/** An app's serverless parts, what they talk to of the same kinds, and the connections between them. */
export function designFrom(ix: Index, app: string, env: string | null): Design {
  const members = designableMembers(ix, app, env);
  const picked = pickedFor(ix, app, env);

  const taken = new Set<string>();
  const ids = new Map<string, string>();
  const components = [...picked.values()].map((n, i) => {
    const kind = FROM_SNAPSHOT[n.kind.type];
    ids.set(n.id, `c${i + 1}`);
    const settings = drawnSettings(n);
    return { id: `c${i + 1}`, kind, name: usable(displayName(n), kind, taken), ...(settings && { settings }) };
  });
  const kindOf = kindIn(ix);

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

/** A design's kind for a component of the account it can hold. */
const kindIn = (ix: Index) => (id: string) => FROM_SNAPSHOT[ix.byId.get(id)!.kind.type];

/**
 * Roles, keys, networks and accounts are how a drawing is set up when deployed, not parts it draws;
 * nor is the internet, which a design's HTTP API is open to already.
 */
const isSetup = (n: ArchNode) => ["identity", "network", "scope"].includes(layerOf(n)) || n.kind.type === "internet";

/** An app's parts a design can't hold. */
const leftOutOf = (ix: Index, app: string, env: string | null) => ix.snap.nodes.filter((n) => n.app?.value === app && inEnv(n, env) && !designable(n) && !isSetup(n));

/** Why a design leaves a component out, in a few words. */
function whyLeftOut(ix: Index, n: ArchNode): string {
  if (layerOf(n) === "external") return "outside your AWS account";
  if (n.kind.type === "api_gateway") return `a ${(n.attrs as { protocol?: string } | null)?.protocol === "WEBSOCKET" ? "WebSocket" : "REST"} API: a design draws HTTP APIs`;
  if (vpcOf(ix, n)) return "it runs in a VPC, which a design doesn't hold yet";
  return `${pluralOf(kindInfo(n).label)} can't be drawn yet`;
}

export interface StartNote {
  /** Components of other apps the drawing holds, as an app's parts talk to them. */
  added: { name: string; app: string | null; why: string }[];
  /** Its parts, and what they talk to, the drawing can't hold. */
  left: { name: string; why: string }[];
  /** The functions drawn, each with the variables it has in the account: neither its code nor they are copied. */
  functions: { name: string; variables: string[] }[];
  /** Its functions in a runtime the code can't be written for, and what they run here. */
  runtimes: { name: string; had: string; runs: string }[];
  /** The tables whose key the scan didn't read. */
  tables: string[];
}

/** What starting a drawing from an app brings in from other apps and leaves out, each with why. */
export function startingFrom(ix: Index, app: string, env: string | null): StartNote {
  const links = talkedTo(ix, designableMembers(ix, app, env));
  const picked = pickedFor(ix, app, env);
  const kindOf = kindIn(ix);
  // Why it came in: the first connection the drawing draws between it and one of the app's parts.
  const why = (n: ArchNode) => {
    for (const link of links.filter((t) => t.other.id === n.id)) {
      const c = asDrawn(link.edge, kindOf);
      if (!c) continue;
      const verb = verbPhrase(c.verb, kindOf(c.to));
      return c.from === n.id ? `it ${verb} ${displayName(link.member)}` : `${displayName(link.member)} ${verb} it`;
    }
    return null;
  };
  const added = [...picked.values()].flatMap((n) => {
    const said = n.app?.value !== app ? why(n) : null;
    return said ? [{ name: displayName(n), app: n.app?.value ?? null, why: said }] : [];
  });
  const beyond = links.map((t) => t.other).filter((n) => !picked.has(n.id) && n.app?.value !== app && inEnv(n, env) && !isSetup(n));
  const left = [...new Map([...leftOutOf(ix, app, env), ...beyond].map((n) => [n.id, n])).values()].map((n) => ({ name: displayName(n), why: whyLeftOut(ix, n) }));
  const drawn = [...picked.values()];
  const functions = drawn.filter((n) => n.kind.type === SNAPSHOT_KIND.lambda_function).map((n) => ({ name: displayName(n), variables: variablesOf(n) }));
  const runtimes = drawn.flatMap((n) => {
    const other = otherRuntime(n);
    return other ? [{ name: displayName(n), ...other }] : [];
  });
  const tables = drawn.filter((n) => n.kind.type === SNAPSHOT_KIND.dynamo_table && !drawnSettings(n)?.key).map((n) => displayName(n));
  return { added, left, functions, runtimes, tables };
}

/** A start's note: what came in from elsewhere, what isn't drawn and what isn't copied, a sentence each when there is any. */
export function startNoteSaid(note: StartNote): string[] {
  const added = note.added.map((x) => `${x.name}${x.app ? `, from ${x.app}` : ""} (${x.why})`);
  const left = note.left.map((x) => `${x.name} (${x.why})`);
  const variables = note.functions.filter((x) => x.variables.length).map((x) => `${x.name} has ${listed(x.variables)}`);
  const runtimes = note.runtimes.map((x) => `${x.name} runs ${x.had} today and ${x.runs} here`);
  return [
    ...(added.length ? [`Added from other apps, as new resources: ${added.join("; ")}.`] : []),
    ...(left.length ? [`Not drawn: ${left.join("; ")}.`] : []),
    ...(note.functions.length ? [`Not copied: each function's own code${variables.length ? ` and variables (${variables.join("; ")})` : ""}.`] : []),
    ...(runtimes.length ? [`${runtimes.join("; ")}.`] : []),
    ...(note.tables.length ? [`Not known: ${note.tables.length === 1 ? `the key of ${note.tables[0]}` : `the keys of ${listed(note.tables)}`}. In the drawing it is a string named id: set yours in its card.`] : []),
  ];
}

/** An app's parts a design can hold, in the environment shown. */
const designableMembers = (ix: Index, app: string, env: string | null) => ix.snap.nodes.filter((n) => n.app?.value === app && designable(n) && inEnv(n, env));

export interface StartableApp {
  app: string;
  /** Of its parts, how many a drawing keeps. */
  kept: number;
  of: number;
}

/**
 * The apps a drawing is worth starting from, best first (the most of them kept, then the most parts,
 * then by name): those it keeps more of than it leaves out, with at least one connection drawn. One
 * whose core can't be drawn would start a few pieces that read as the app.
 */
export function startableApps(ix: Index, apps: string[], env: string | null): StartableApp[] {
  return apps
    .flatMap((app) => {
      const kept = designableMembers(ix, app, env).length;
      const left = leftOutOf(ix, app, env).length;
      return kept > left && designFrom(ix, app, env).connections.length > 0 ? [{ app, kept, of: kept + left }] : [];
    })
    .sort((a, b) => b.kept / b.of - a.kept / a.of || b.kept - a.kept || a.app.localeCompare(b.app));
}

/** How an app to start from is offered: "billing, 4 of its 5 parts", or "all its parts". */
export const partsKept = (s: StartableApp) => `${s.app}, ${s.kept === s.of ? "all its parts" : `${s.kept} of its ${s.of} parts`}`;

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
      components: components.map((c) => {
        const settings = readSettings(c.settings);
        return { id: c.id as string, kind: c.kind as DesignKind, name: c.name as string, ...(settings && { settings }) };
      }),
      connections: connections.map((l) => ({ from: l.from as string, to: l.to as string, verb: l.verb as DesignVerb })),
    };
  } catch {
    return null;
  }
}
