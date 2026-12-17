// The apps the rail lists, with how many components, environments, findings and their worst health.
import type { Finding } from "./types";
import { type Index, inEnv } from "./graph";
import { envName, layerOf } from "./vocabulary";

export interface AppSummary {
  name: string;
  count: number;
  envs: string[];
  findings: number;
  health: "ok" | "warning" | "alarm" | "unknown";
}

export function apps(ix: Index, env: string | null, fs: Finding[]): AppSummary[] {
  const m = new Map<string, AppSummary>();
  const fByNode = new Map<string, number>();
  fs.forEach((f) => fByNode.set(f.node, (fByNode.get(f.node) ?? 0) + 1));
  for (const n of ix.snap.nodes) {
    if (!n.app || !inEnv(n, env)) continue;
    const s = m.get(n.app.value) ?? { name: n.app.value, count: 0, envs: [], findings: 0, health: "unknown" };
    // Roles, keys and secrets aren't drawn: the components they set up name them.
    if (layerOf(n) !== "identity") s.count++;
    s.findings += fByNode.get(n.id) ?? 0;
    if (n.env && !s.envs.includes(envName(n.env.value))) s.envs.push(envName(n.env.value));
    const rank = { unknown: 0, ok: 1, warning: 2, alarm: 3 } as const;
    if (rank[n.health] > rank[s.health]) s.health = n.health;
    m.set(s.name, s);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
