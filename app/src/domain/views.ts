// The resources a diagram draws, with the first ring of what they talk to.
import type { ArchEdge, ArchNode } from "./types";
import { type Index, inEnv, inNoEnv, mappable, shown, vpcOf } from "./graph";
import { edgeVerbTo, layerOf } from "./vocabulary";

export interface ViewNode {
  id: string;
  node?: ArchNode;
  role: "member" | "neighbor" | "external";
  /** The VPC it runs in. */
  group?: string;
}

export interface View {
  nodes: ViewNode[];
  /** The VPCs its resources run in. */
  groups: ArchNode[];
}

/** One app: its resources, plus the first ring of things it talks to. */
export function appView(ix: Index, app: string, env: string | null, permissions = false): View {
  const members = ix.snap.nodes.filter((n) => n.app?.value === app && inEnv(n, env) && mappable(n));
  return resourceView(ix, members, permissions);
}

/** Every resource of the account in an environment, for views that draw resources, not apps. */
export function everythingView(ix: Index, env: string | null, permissions = false): View {
  // In an environment, what belongs to none (the internet, a third party) comes in only as a neighbour
  // of something there: otherwise it would bring the other environments with it. What no environment
  // would draw at all is drawn in each.
  const own = ix.snap.nodes.filter((n) => mappable(n) && (env === null || (n.env ? inEnv(n, env) : inNoEnv(ix, n))));
  return resourceView(ix, own, permissions);
}

function resourceView(ix: Index, members: ArchNode[], permissions: boolean): View {
  const ids = new Set(members.map((n) => n.id));
  const nodes = new Map<string, ViewNode>();
  members.forEach((n) => nodes.set(n.id, { id: n.id, node: n, role: "member" }));

  for (const e of ix.snap.edges) {
    if (e.kind === "network_reachable") continue;
    if (!ids.has(e.from) && !ids.has(e.to)) continue;
    if (!shown(ix, e, permissions)) continue;
    for (const end of [e.from, e.to]) {
      if (nodes.has(end)) continue;
      const n = ix.byId.get(end);
      if (!n || !(mappable(n) || n.kind.type === "internet")) continue;
      nodes.set(end, { id: end, node: n, role: layerOf(n) === "external" ? "external" : "neighbor" });
    }
  }

  const groups = new Map<string, ArchNode>();
  for (const v of nodes.values()) {
    const vpc = v.node && vpcOf(ix, v.node);
    if (vpc) {
      v.group = vpc.id;
      groups.set(vpc.id, vpc);
    }
  }
  return { nodes: [...nodes.values()], groups: [...groups.values()] };
}

/** A queue, topic or stream handing work to its consumer reads as delivery, not as the queue reading. */
export const hopVerb = (h: { kind: ArchEdge["kind"]; mode: "sync" | "async" }, target?: string) =>
  h.mode === "async" && (h.kind === "reads" || h.kind === "subscribes") ? "delivers to" : edgeVerbTo(h.kind, target);
