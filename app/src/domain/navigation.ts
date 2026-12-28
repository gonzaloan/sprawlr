// The apps the rail lists, with how many components, environments, findings and their worst health.
import type { ArchNode, Finding } from "./types";
import { type Flag, urgencyRank } from "./canvas";
import { talksOf, type Talk } from "./canvas";
import { type Index, inEnv, strength } from "./graph";
import { displayName, envName, layerOf } from "./vocabulary";

export interface AppSummary {
  name: string;
  count: number;
  envs: string[];
  findings: number;
  health: "ok" | "warning" | "alarm" | "unknown";
}

/** A component an app is made of. Roles, keys and secrets aren't drawn: the components they set up name them. */
const isPart = (n: ArchNode) => layerOf(n) !== "identity";

/** What an app is made of in the environment shown, what is flagged first. */
export function partsOf(ix: Index, app: string, env: string | null, flags: ReadonlyMap<string, Flag>): ArchNode[] {
  const rank = (n: ArchNode) => urgencyRank(flags.get(n.id));
  return ix.snap.nodes
    .filter((n) => n.app?.value === app && inEnv(n, env) && isPart(n))
    .sort((a, b) => rank(a) - rank(b) || displayName(a).localeCompare(displayName(b)));
}

/** A component outside an app that its parts talk to, and what is said between them. */
export interface Neighbour {
  node: ArchNode;
  /** "delivers to InvoiceProcessor", "InvoiceProcessor calls it", "report-generator reads it (allowed by IAM)". */
  said: string[];
}

/** Who else an app talks to: first what comes into it, then what it goes to, as the diagram's lines say it. */
export function neighboursOf(ix: Index, parts: ArchNode[], called: (n: ArchNode) => string): Neighbour[] {
  const own = new Set(parts.map((n) => n.id));
  const found = new Map<string, Neighbour>();
  const talks = parts.map((part) => ({ part, ...talksOf(ix, part.id) }));
  const add = ({ other, edge }: Talk, talk: string) => {
    const node = ix.byId.get(other);
    if (!node || own.has(other)) return;
    const said = strength(edge) === "permitted" ? `${talk} (allowed by IAM)` : talk;
    const n = found.get(other) ?? { node, said: [] };
    if (!n.said.includes(said)) n.said.push(said);
    found.set(other, n);
  };
  for (const { part, into } of talks) for (const t of into) add(t, `${t.verb} ${called(part)}`);
  for (const { part, out } of talks) for (const t of out) add(t, `${called(part)} ${t.verb} it`);
  return [...found.values()];
}

export function apps(ix: Index, env: string | null, fs: Finding[]): AppSummary[] {
  const m = new Map<string, AppSummary>();
  const fByNode = new Map<string, number>();
  fs.forEach((f) => fByNode.set(f.node, (fByNode.get(f.node) ?? 0) + 1));
  for (const n of ix.snap.nodes) {
    if (!n.app || !inEnv(n, env)) continue;
    const s = m.get(n.app.value) ?? { name: n.app.value, count: 0, envs: [], findings: 0, health: "unknown" };
    if (isPart(n)) s.count++;
    s.findings += fByNode.get(n.id) ?? 0;
    if (n.env && !s.envs.includes(envName(n.env.value))) s.envs.push(envName(n.env.value));
    const rank = { unknown: 0, ok: 1, warning: 2, alarm: 3 } as const;
    if (rank[n.health] > rank[s.health]) s.health = n.health;
    m.set(s.name, s);
  }
  return [...m.values()].filter((a) => a.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
