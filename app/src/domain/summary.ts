// What a component does in this account, in a sentence or two, from its connections:
// "Behind checkout-alb. Writes checkout-orders-db. Publishes to checkout-notifications and 2 more."
import { permissionOnly, shown, type Index } from "./graph";
import { displayName, layerOf } from "./vocabulary";
import type { ArchEdge, ArchNode } from "./types";

/** Connections that are how a component is set up (roles, keys, secrets, network reach), not what it does. */
export const SETUP_KINDS: ReadonlySet<ArchEdge["kind"]> = new Set<ArchEdge["kind"]>(["assumes_role", "uses_secret", "encrypted_with", "network_reachable", "exposed_via"]);

const isQueue = (n: ArchNode | undefined) => !!n && layerOf(n) === "integration";

interface Reached {
  node: ArchNode;
  /** Known only from IAM. */
  iam: boolean;
}

function names(reached: Reached[], mark: boolean): string {
  const byId = new Map<string, Reached>();
  for (const r of reached) {
    const was = byId.get(r.node.id);
    byId.set(r.node.id, { node: r.node, iam: (was?.iam ?? true) && r.iam });
  }
  const unique = [...byId.values()].map((r) => `${displayName(r.node)}${mark && r.iam ? " (allowed by IAM)" : ""}`).sort((a, b) => a.localeCompare(b));
  if (unique.length <= 2) return unique.join(" and ");
  return `${unique[0]} and ${unique.length - 1} more`;
}

export function doesHere(ix: Index, id: string): string | null {
  const me = ix.byId.get(id);
  if (!me) return null;
  // What only IAM allows is left out, unless IAM is all sprawlr knows about the component it comes from.
  const known = (e: ArchEdge) => !SETUP_KINDS.has(e.kind) && shown(ix, e, false);
  const ins = (ix.inc.get(id) ?? []).filter(known);
  const outs = (ix.out.get(id) ?? []).filter(known);
  const node = (nid: string) => ix.byId.get(nid);
  const reach = (e: ArchEdge, end: string): Reached | null => {
    const n = node(end);
    return n ? { node: n, iam: permissionOnly(e) } : null;
  };
  const from = (kinds: ArchEdge["kind"][]) => ins.filter((e) => kinds.includes(e.kind)).map((e) => reach(e, e.from)).filter((r): r is Reached => !!r);
  const to = (kinds: ArchEdge["kind"][], keep: (n: ArchNode) => boolean = () => true) =>
    outs
      .filter((e) => kinds.includes(e.kind))
      .map((e) => reach(e, e.to))
      .filter((r): r is Reached => !!r && keep(r.node));

  const parts: [string, Reached[]][] = isQueue(me)
    ? [
        ["Gets messages from", from(["publishes", "writes"])],
        ["Delivers to", [...from(["reads", "subscribes"]), ...to(["invokes", "routes_to", "publishes"])]],
      ]
    : [
        ["Behind", from(["routes_to"])],
        ["Called by", from(["invokes"])],
        ["Takes work from", to(["reads", "subscribes"], isQueue)],
        ["Sends requests to", to(["routes_to"])],
        ["Calls", to(["invokes"])],
        ["Reads", to(["reads"], (n) => !isQueue(n))],
        ["Writes", to(["writes"])],
        ["Publishes to", to(["publishes"])],
      ];
  // When IAM is all sprawlr knows, one sentence says so; otherwise each such name says it.
  const onlyIam = [...ins, ...outs].every(permissionOnly);
  const said = parts.filter(([, reached]) => reached.length).map(([verb, reached]) => `${verb} ${names(reached, !onlyIam)}.`);
  if (!said.length) return null;
  return onlyIam ? `${said.join(" ")} Allowed by its role, not seen in use.` : said.join(" ");
}

/** The secrets a component reads and the keys that encrypt it: how it is set up, not boxes on the diagram. */
export function setupOf(ix: Index, id: string): { secrets: ArchNode[]; keys: ArchNode[] } {
  const to = (kind: ArchEdge["kind"]) =>
    (ix.out.get(id) ?? [])
      .filter((e) => e.kind === kind)
      .map((e) => ix.byId.get(e.to))
      .filter((n): n is ArchNode => !!n);
  return { secrets: to("uses_secret"), keys: to("encrypted_with") };
}
