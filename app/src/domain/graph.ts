// The snapshot as a graph: index, evidence strength, filters, search, blast radius.
import type { ArchEdge, ArchNode, EvidenceKind, Snapshot } from "./types";
import { displayName, envName, kindInfo, layerOf } from "./vocabulary";

export const RANK: Record<EvidenceKind, number> = { permitted: 0, declared: 1, observed: 2 };

export function strength(e: ArchEdge): EvidenceKind {
  return e.evidence.reduce<EvidenceKind>((best, ev) => (RANK[ev.kind] > RANK[best] ? ev.kind : best), "permitted");
}

/** Edges whose failure propagates (mirrors EdgeKind::is_runtime_dependency in Rust). */
export const isRuntime = (e: ArchEdge) => e.kind !== "network_reachable" && e.kind !== "assumes_role";

export interface Index {
  snap: Snapshot;
  byId: Map<string, ArchNode>;
  out: Map<string, ArchEdge[]>;
  inc: Map<string, ArchEdge[]>;
  /** Resources whose connections are known only from IAM (an EC2 worker: its code is out of sight). */
  iamMapped: Set<string>;
  /** Resources only IAM connects to anything (the tables of a function that also talks to others): without it, nothing says who uses them. */
  iamReached: Set<string>;
}

/** Connection that only an IAM policy allows: nothing in configuration or traffic shows it. */
export const permissionOnly = (e: ArchEdge) => strength(e) === "permitted";

const WORK = new Set(["reads", "writes", "publishes", "invokes", "subscribes", "routes_to"]);

/** Permission-only connections are hidden unless asked for, except where they are the only map. */
export function shown(ix: Index, e: ArchEdge, permissions: boolean): boolean {
  return permissions || !permissionOnly(e) || ix.iamMapped.has(e.from) || ix.iamReached.has(e.to);
}

export function buildIndex(snap: Snapshot): Index {
  const byId = new Map(snap.nodes.map((n) => [n.id, n]));
  const out = new Map<string, ArchEdge[]>();
  const inc = new Map<string, ArchEdge[]>();
  for (const e of snap.edges) {
    (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
    (inc.get(e.to) ?? inc.set(e.to, []).get(e.to)!).push(e);
  }
  const onlyIam = (edges: ArchEdge[]) => {
    const work = edges.filter((e) => WORK.has(e.kind));
    return work.length > 0 && work.every(permissionOnly);
  };
  const iamMapped = new Set([...out].filter(([, list]) => onlyIam(list)).map(([id]) => id));
  const iamReached = new Set([...inc].filter(([id, list]) => onlyIam([...list, ...(out.get(id) ?? [])])).map(([id]) => id));
  return { snap, byId, out, inc, iamMapped, iamReached };
}

/** Nearest VPC containing the node (the "territory" it lives in), if any. */
export function vpcOf(ix: Index, n: ArchNode): ArchNode | undefined {
  let cur = n.parent ? ix.byId.get(n.parent) : undefined;
  for (let i = 0; cur && i < 8; i++) {
    if (cur.kind.type === "vpc") return cur;
    cur = cur.parent ? ix.byId.get(cur.parent) : undefined;
  }
  return undefined;
}

export function envs(ix: Index): string[] {
  const s = new Set<string>();
  ix.snap.nodes.forEach((n) => n.env && s.add(envName(n.env.value)));
  const order = ["prod", "staging", "test", "dev"];
  return [...s].sort((a, b) => (order.indexOf(a) + 99) % 99 - (order.indexOf(b) + 99) % 99 || a.localeCompare(b));
}

/**
 * Environments worth switching between: only when some app runs in more than one of them, and
 * only those apps run in. Otherwise a switch would only hide resources (a lone `test` role, a
 * tagged `prod` site).
 */
export function envChoices(ix: Index): string[] {
  const byApp = new Map<string, Set<string>>();
  for (const n of ix.snap.nodes) {
    if (!n.app || !n.env) continue;
    const s = byApp.get(n.app.value) ?? new Set<string>();
    s.add(envName(n.env.value));
    byApp.set(n.app.value, s);
  }
  if (![...byApp.values()].some((s) => s.size > 1)) return [];
  const used = new Set([...byApp.values()].flatMap((s) => [...s]));
  return envs(ix).filter((e) => used.has(e));
}

/** The environment the diagram opens on: prod, or the first there is. Every one at once is only for what Find or a link can't show otherwise. */
export const firstEnv = (choices: string[]): string | null => (choices.includes("prod") ? "prod" : (choices[0] ?? null));

/** A flow's name as the rail lists it: without its environment's suffix when that environment is shown. */
export const flowLabel = (f: { name: string; env: string | null }, shown: string | null): string =>
  shown && f.env === shown ? f.name.replace(` (${f.env})`, "") : f.name;

/** The environment of `other` when it is another than `id`'s: a connection across environments says so. */
export function otherEnv(ix: Index, id: string, other: string): string | undefined {
  const [a, b] = [ix.byId.get(id)?.env, ix.byId.get(other)?.env];
  return a && b && envName(a.value) !== envName(b.value) ? envName(b.value) : undefined;
}

export const inEnv = (n: ArchNode, env: string | null) => env === null || (n.env ? envName(n.env.value) === env : true);

/**
 * Something no environment would draw: none of its own, not outside AWS, and nothing with an
 * environment talks to it or is talked to by it. Each environment draws it, so it never disappears.
 */
export function inNoEnv(ix: Index, n: ArchNode): boolean {
  if (n.env || layerOf(n) === "external" || n.kind.type === "internet") return false;
  const hasEnv = (id: string) => !!ix.byId.get(id)?.env;
  const runtime = (e: ArchEdge) => e.kind !== "network_reachable";
  return !(ix.out.get(n.id) ?? []).some((e) => runtime(e) && hasEnv(e.to)) && !(ix.inc.get(n.id) ?? []).some((e) => runtime(e) && hasEnv(e.from));
}

/**
 * In an environment, what belongs to none (the internet, a third party) counts only through what
 * uses it there, and what nothing with an environment uses counts in each.
 */
export function inEnvOf(ix: Index, n: ArchNode, env: string | null): boolean {
  if (env === null || n.env) return inEnv(n, env);
  if (inNoEnv(ix, n)) return true;
  const ofEnv = (id: string) => {
    const o = ix.byId.get(id);
    return !!o?.env && envName(o.env.value) === env;
  };
  return (ix.out.get(n.id) ?? []).some((e) => ofEnv(e.to)) || (ix.inc.get(n.id) ?? []).some((e) => ofEnv(e.from));
}

/** Resources the map shows: everything except account/region scaffolding and raw network plumbing. */
export const mappable = (n: ArchNode) => !["scope", "network"].includes(layerOf(n));

/**
 * Everything that breaks if `id` fails: what needs it, directly or not. What only hands work on (a
 * queue to its dead-letter queue, a bucket's notices) goes on when nobody takes it, and so does what is
 * outside the account; a consumer is one only when nothing else runs it, and what runs it never is.
 * Mirrors ArchGraph::needing: `counts` leaves out connections, those only IAM allows for instance.
 */
export function blastRadius(ix: Index, id: string, counts: (e: ArchEdge) => boolean = () => true): Set<string> {
  const broken = new Set<string>();
  const idle = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const failed = queue.shift()!;
    for (const e of ix.inc.get(failed) ?? []) {
      if (e.from === id || !isRuntime(e) || !counts(e) || goesOnWithout(ix, e)) continue;
      if (feeds(ix, e)) {
        if (runsOnlyOn(ix, e.from, failed)) idle.add(e.from);
      } else if (!broken.has(e.from)) {
        broken.add(e.from);
        queue.push(e.from);
      }
    }
  }
  return new Set([...broken, ...idle]);
}

/** What depends on `id`, by certainty: through connections configured or seen (it breaks), and only through what IAM allows (it might). Mirrors ArchGraph::dependents. */
export function dependents(ix: Index, id: string): { sure: string[]; might: string[] } {
  const sure = blastRadius(ix, id, (e) => !permissionOnly(e));
  return { sure: [...sure], might: [...blastRadius(ix, id)].filter((x) => !sure.has(x)) };
}

const BUFFERS = new Set(["sqs_queue", "sns_topic", "event_bus", "kinesis_stream"]);
const isBuffer = (n: ArchNode | undefined) => !!n && BUFFERS.has(n.kind.type);
const HANDS_ON = new Set(["publishes", "invokes", "subscribes"]);

/** Whether what a connection comes from keeps working when what it goes to fails. */
function goesOnWithout(ix: Index, e: ArchEdge): boolean {
  const n = ix.byId.get(e.from);
  if (!n || layerOf(n) === "external") return true;
  return HANDS_ON.has(e.kind) && (isBuffer(n) || layerOf(n) === "data");
}

/** Whether a connection is a consumer taking the work handed to it, rather than calling where it comes from. */
const feeds = (ix: Index, e: ArchEdge) =>
  e.kind === "subscribes" || (e.kind === "reads" && (isBuffer(ix.byId.get(e.to)) || e.evidence.some((v) => v.source === "lambda:event_source_mapping")));

/**
 * What goes on working with nothing more to take: what a queue that fails handed work to, and what
 * the queues only it, or what it breaks, sent to. What is outside the account isn't followed.
 */
export function goesUnfed(ix: Index, id: string): string[] {
  const { sure, might } = dependents(ix, id);
  const stopped = new Set([...sure, id]);
  // What might stop is said to, not to keep working.
  const unsure = new Set(might);
  const seen = (edges: ArchEdge[] | undefined) => (edges ?? []).filter((e) => !permissionOnly(e) && isRuntime(e));
  const takers = (buffer: string) => seen(ix.inc.get(buffer)).filter((e) => feeds(ix, e)).map((e) => e.from);
  const senders = (buffer: string) => [
    ...seen(ix.inc.get(buffer)).filter((e) => !feeds(ix, e)).map((e) => e.from),
    ...seen(ix.out.get(buffer)).filter((e) => feeds(ix, e)).map((e) => e.to),
  ];
  const buffers = ix.snap.nodes.filter(isBuffer).map((n) => n.id);
  const dry = new Set([id]);
  for (let before = 0; before < dry.size; ) {
    before = dry.size;
    for (const b of buffers) {
      const from = senders(b);
      if (from.length > 0 && from.every((s) => stopped.has(s) || dry.has(s))) dry.add(b);
    }
  }
  const fed = (c: string) => !stopped.has(c) && !unsure.has(c) && !isBuffer(ix.byId.get(c)) && layerOf(ix.byId.get(c)!) !== "external";
  return [...new Set([...dry].flatMap(takers))].filter(fed);
}

/** Whether a consumer has nothing else to run it than what `source` hands it. */
const runsOnlyOn = (ix: Index, consumer: string, source: string) =>
  !(ix.inc.get(consumer) ?? []).some((e) => e.kind === "invokes" || e.kind === "routes_to") &&
  !(ix.out.get(consumer) ?? []).some((e) => e.to !== source && feeds(ix, e));

/** The resources a security group guards: those that list it among their security groups. */
export function guardedBy(ix: Index, sg: string): ArchNode[] {
  return ix.snap.nodes.filter((n) => {
    const groups = (n.attrs as { security_groups?: unknown } | null)?.security_groups;
    return Array.isArray(groups) && groups.includes(sg);
  });
}

/** The network pieces the diagram draws inside a VPC: what traffic goes out or in through. */
export const GATEWAYS = new Set(["nat_gateway", "internet_gateway", "vpc_endpoint"]);

/**
 * Whether a component not on one environment's diagram is on another's: it runs there and is of a
 * kind the diagram draws. Showing every environment then brings it in; for anything else it wouldn't.
 */
export function drawnInAnother(n: ArchNode, env: string | null): boolean {
  const drawable = (mappable(n) && layerOf(n) !== "identity") || GATEWAYS.has(n.kind.type);
  return env !== null && drawable && !!n.env && envName(n.env.value) !== env;
}

/** Resources whose name, kind, app or identifier matches every word typed, drawn or not. */
export function search(ix: Index, q: string, limit = 8, env: string | null = null): ArchNode[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hay = (n: ArchNode) => `${displayName(n)} ${n.name} ${kindInfo(n).label} ${n.app?.value ?? ""} ${n.id}`.toLowerCase();
  // What the environment shown has comes first, then what the diagram draws before how it is set up
  // (a security group, a role, a key) unless named exactly, then names that start with what was typed.
  const elsewhere = (n: ArchNode) => Number(!inEnv(n, env));
  const exact = (n: ArchNode) => Number(displayName(n).toLowerCase() !== q.trim().toLowerCase());
  const setup = (n: ArchNode) => Number(n.kind.type === "security_group" || layerOf(n) === "identity");
  const later = (n: ArchNode) => Number(!displayName(n).toLowerCase().startsWith(words[0]));
  return ix.snap.nodes
    // Everything with a panel: the account and its regions are scaffolding, the rest can be opened.
    .filter((n) => layerOf(n) !== "scope" && words.every((w) => hay(n).includes(w)))
    .sort((a, b) => elsewhere(a) - elsewhere(b) || exact(a) - exact(b) || setup(a) - setup(b) || later(a) - later(b) || displayName(a).localeCompare(displayName(b)))
    .slice(0, limit);
}
