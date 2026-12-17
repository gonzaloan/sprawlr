// What a component does in this account, in a sentence or two, from its connections:
// "Behind checkout-alb. Writes checkout-orders-db. Publishes to checkout-notifications and 2 more."
import { nameList, withEnv } from "./format";
import { guardedBy, otherEnv, permissionOnly, shown, type Index } from "./graph";
import { SETUP_KINDS, displayName, layerOf } from "./vocabulary";
import type { ArchEdge, ArchNode } from "./types";

/** What hands messages on (a queue, a topic, a bus, a stream); a state machine runs its steps, it invokes them. */
const isQueue = (n: ArchNode | undefined) => !!n && layerOf(n) === "integration" && n.kind.type !== "state_machine";
const outside = (n: ArchNode) => n.kind.type === "external_endpoint";

interface Reached {
  node: ArchNode;
  /** Known only from IAM. */
  iam: boolean;
  /** Its environment, when another than the component's. */
  env?: string;
}

function names(reached: Reached[], mark: boolean): string {
  const byId = new Map<string, Reached>();
  for (const r of reached) {
    const was = byId.get(r.node.id);
    byId.set(r.node.id, { ...r, iam: (was?.iam ?? true) && r.iam });
  }
  const unique = [...byId.values()].map((r) => `${withEnv(displayName(r.node), r.env)}${mark && r.iam ? " (allowed by IAM)" : ""}`).sort((a, b) => a.localeCompare(b));
  if (unique.length <= 2) return unique.join(" and ");
  return `${unique[0]} and ${unique.length - 1} more`;
}

export function doesHere(ix: Index, id: string): string | null {
  const me = ix.byId.get(id);
  if (!me) return null;
  // A key, a secret or a role is how others are set up: what uses it is all it does.
  if (layerOf(me) === "identity") return setupFor(ix, id);
  if (me.kind.type === "security_group") return guards(ix, me);
  // What only IAM allows is left out, unless IAM is all sprawlr knows about the component it comes from.
  const known = (e: ArchEdge) => !SETUP_KINDS.has(e.kind) && shown(ix, e, false);
  const ins = (ix.inc.get(id) ?? []).filter(known);
  const outs = (ix.out.get(id) ?? []).filter(known);
  const node = (nid: string) => ix.byId.get(nid);
  const reach = (e: ArchEdge, end: string): Reached | null => {
    const n = node(end);
    return n ? { node: n, iam: permissionOnly(e), env: otherEnv(ix, id, end) } : null;
  };
  const from = (kinds: ArchEdge["kind"][]) => ins.filter((e) => kinds.includes(e.kind)).map((e) => reach(e, e.from)).filter((r): r is Reached => !!r);
  const to = (kinds: ArchEdge["kind"][], keep: (n: ArchNode) => boolean = () => true) =>
    outs
      .filter((e) => kinds.includes(e.kind))
      .map((e) => reach(e, e.to))
      .filter((r): r is Reached => !!r && keep(r.node));

  const parts: [string, Reached[]][] = isQueue(me)
    ? [
        // The verbs its lines use: what reads it is delivered to; what it starts itself is invoked or published to.
        ["Gets messages from", from(["publishes", "writes"])],
        ["Delivers to", from(["reads", "subscribes"])],
        ["Invokes", to(["invokes"], (n) => !outside(n))],
        ["Calls", to(["invokes"], outside)],
        ["Routes to", to(["routes_to"])],
        ["Sends to", to(["publishes"], (n) => n.kind.type === "sqs_queue")],
        ["Publishes to", to(["publishes"], (n) => n.kind.type !== "sqs_queue")],
      ]
    : [
        ["Behind", from(["routes_to"])],
        // What comes in reads as its line does, turned round: "invokes" is invoked by, "delivers to" gets messages from.
        ["Invoked by", from(["invokes"])],
        ["Gets messages from", to(["reads", "subscribes"], isQueue)],
        ["Routes to", to(["routes_to"])],
        ["Invokes", to(["invokes"], (n) => !outside(n))],
        ["Calls", to(["invokes"], outside)],
        ["Reads", to(["reads"], (n) => !isQueue(n))],
        ["Writes", to(["writes"])],
        // A queue is sent to, as SQS says; a topic or a bus is published to.
        ["Sends to", to(["publishes"], (n) => n.kind.type === "sqs_queue")],
        ["Publishes to", to(["publishes"], (n) => n.kind.type !== "sqs_queue")],
        // A store starts nothing: who writes and reads it is what it does here.
        ["Written by", from(["writes"])],
        ["Read by", from(["reads"])],
      ];
  // When IAM is all sprawlr knows, one sentence says so; otherwise each such name says it.
  const onlyIam = [...ins, ...outs].every(permissionOnly);
  const said = parts.filter(([, reached]) => reached.length).map(([verb, reached]) => `${verb} ${names(reached, !onlyIam)}.`);
  if (!said.length) return null;
  return onlyIam ? `${said.join(" ")} These connections are allowed by its role but weren't seen in traffic.` : said.join(" ");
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

/** What uses a key, a secret or a role, in one sentence. */
function setupFor(ix: Index, id: string): string | null {
  const by = (kind: ArchEdge["kind"]) => [...new Set((ix.inc.get(id) ?? []).filter((e) => e.kind === kind).map((e) => e.from))].map((n) => ix.byId.get(n)).filter((n): n is ArchNode => !!n);
  const parts: [string, ArchNode[]][] = [
    ["Encrypts", by("encrypted_with")],
    ["Used by", by("uses_secret")],
    ["Taken on by", by("assumes_role")],
  ];
  const said = parts.filter(([, ns]) => ns.length).map(([verb, ns]) => `${verb} ${names(ns.map((node) => ({ node, iam: false })), false)}.`);
  return said.length ? said.join(" ") : null;
}

/** What a security group guards and what it lets in: "Guards checkout-alb. Lets in tcp 443 from the internet." */
function guards(ix: Index, sg: ArchNode): string | null {
  const guarded = guardedBy(ix, sg.id);
  const parts = [
    guarded.length ? `Guards ${names(guarded.map((node) => ({ node, iam: false })), false)}.` : "Guards nothing the scan read.",
    letsIn(ix, sg),
  ];
  return parts.filter(Boolean).join(" ");
}

/**
 * A security group's rules, saying which let the internet in: the evidence of the internet's
 * connection to it names them. A scan that didn't name them says only that one does.
 */
function letsIn(ix: Index, sg: ArchNode): string | null {
  const a = (sg.attrs ?? {}) as { ingress?: string[]; open_to_internet?: boolean };
  const rules = a.ingress ?? [];
  if (!rules.length) return null;
  const fromInternet = (ix.inc.get(sg.id) ?? []).filter((e) => e.from === "internet");
  const open = new Set(fromInternet.flatMap((e) => e.evidence.map((v) => v.detail)).filter((d): d is string => !!d && rules.includes(d)));
  const inside = rules.filter((r) => !open.has(r));
  if (open.size) return `Lets in ${nameList([...open])} from the internet${inside.length ? `, and ${nameList(inside)}` : ""}.`;
  const anyOpen = a.open_to_internet || fromInternet.length > 0;
  if (!anyOpen) return `Lets in ${nameList(rules)}.`;
  return rules.length === 1 ? `Lets in ${rules[0]} from the internet.` : `Lets in ${nameList(rules)}, at least one from the internet.`;
}
