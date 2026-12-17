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
}

/** Connection that only an IAM policy allows: nothing in configuration or traffic shows it. */
export const permissionOnly = (e: ArchEdge) => strength(e) === "permitted";

const WORK = new Set(["reads", "writes", "publishes", "invokes", "subscribes", "routes_to"]);

/** Permission-only connections are hidden unless asked for, except where they are the only map. */
export function shown(ix: Index, e: ArchEdge, permissions: boolean): boolean {
  return permissions || !permissionOnly(e) || ix.iamMapped.has(e.from);
}

export function buildIndex(snap: Snapshot): Index {
  const byId = new Map(snap.nodes.map((n) => [n.id, n]));
  const out = new Map<string, ArchEdge[]>();
  const inc = new Map<string, ArchEdge[]>();
  for (const e of snap.edges) {
    (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
    (inc.get(e.to) ?? inc.set(e.to, []).get(e.to)!).push(e);
  }
  const iamMapped = new Set<string>();
  for (const [id, list] of out) {
    const work = list.filter((e) => WORK.has(e.kind));
    if (work.length && work.every(permissionOnly)) iamMapped.add(id);
  }
  return { snap, byId, out, inc, iamMapped };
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

/** Everything that breaks if `id` fails. Mirrors ArchGraph::blast_radius. */
export function blastRadius(ix: Index, id: string): Set<string> {
  const out = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of ix.inc.get(cur) ?? []) {
      if (!isRuntime(e) || out.has(e.from) || e.from === id) continue;
      out.add(e.from);
      queue.push(e.from);
    }
  }
  return out;
}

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
