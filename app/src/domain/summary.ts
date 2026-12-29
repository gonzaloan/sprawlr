// What a component does in this account, in a sentence or two, from its connections:
// "Behind checkout-alb. Writes checkout-orders-db. Publishes to checkout-notifications and 2 more."
import { nameList, withEnv } from "./format";
import { guardedBy, otherEnv, permissionOnly, shown, type Index } from "./graph";
import { SETUP_KINDS, displayName, groupLabel, kindInfo, layerOf } from "./vocabulary";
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

type Called = (n: ArchNode) => string;

/** Each component once: known from IAM alone only when every connection to it is. */
function once(reached: Reached[]): Reached[] {
  const byId = new Map<string, Reached>();
  for (const r of reached) byId.set(r.node.id, { ...r, iam: (byId.get(r.node.id)?.iam ?? true) && r.iam });
  return [...byId.values()];
}

/** A sentence in pieces: words, and the components it names, which the panel opens. */
export type Said = (string | { id: string; text: string })[];

/** "a, b and c", each in its pieces. */
const listed = (items: Said[]): Said => items.flatMap((x, i) => (i === 0 ? x : [i === items.length - 1 ? " and " : ", ", ...x]));
const inWords = (said: Said): string => said.map((p) => (typeof p === "string" ? p : p.text)).join("");
/** Sentences one after another. */
const inOrder = (sentences: Said[]): Said => sentences.flatMap((x, i) => (i === 0 ? x : [" ", ...x]));

/** Up to this many are named, or counted by kind; past it, the first and how many more. */
const NAMED = 3;

/** "a, b and c"; more than that, how many of each kind: "site and 9 DynamoDB tables". */
function names(reached: Reached[], mark: boolean, called: Called = displayName): Said {
  const marked = (r: Reached) => (mark && r.iam ? [" (allowed by IAM)"] : []);
  const named = (rs: Reached[]) =>
    rs.map((r): Said => [{ id: r.node.id, text: withEnv(called(r.node), r.env) }, ...marked(r)]).sort((a, b) => inWords(a).localeCompare(inWords(b)));
  if (reached.length <= NAMED) return listed(named(reached));
  const counted = (n: number, r: Reached): Said => [withEnv(groupLabel(n, kindInfo(r.node).label), r.env), ...marked(r)];
  const kinds = new Map<string, Reached[]>();
  for (const r of reached) {
    const kind = inWords(counted(0, r));
    kinds.set(kind, [...(kinds.get(kind) ?? []), r]);
  }
  const many = [...kinds.values()].filter((rs) => rs.length >= NAMED).sort((a, b) => b.length - a.length);
  const few = [...kinds.values()].filter((rs) => rs.length < NAMED).flat();
  const groups = many.map((rs) => counted(rs.length, rs[0]));
  if (few.length + many.length <= NAMED) return listed([...named(few), ...groups]);
  return [...(groups[0] ?? named(few)[0]), ` and ${reached.length - (many[0]?.length ?? 1)} more`];
}

/** What it does here, as one text. */
export function doesHere(ix: Index, id: string, called?: Called): string | null {
  const said = saidHere(ix, id, called);
  return said && inWords(said);
}

/** `called`: what to call the others, when the diagram beside it has shorter names for them. */
export function saidHere(ix: Index, id: string, called: Called = displayName): Said | null {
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

  const parts: Part[] = isQueue(me)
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
        ["Behind", from(["routes_to"]).filter((r) => r.node.kind.type !== "internet")],
        // What comes in reads as its line does, turned round: "invokes" is invoked by, "delivers to" gets messages from.
        [outside(me) ? "Called by" : "Invoked by", from(["invokes"])],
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
  const said = together(parts.map(([verb, reached]) => [verb, once(reached)]))
    .filter(([, reached]) => reached.length)
    .map(([verb, reached]): Said => [`${verb} `, ...names(reached, !onlyIam, called), "."]);
  if (ins.some((e) => e.kind === "routes_to" && node(e.from)?.kind.type === "internet")) said.unshift(["Reached from the internet."]);
  if (said.length && onlyIam) said.push(["This is what IAM allows; none of it was seen in traffic."]);
  const told = toldBy(me);
  if (told) said.push([told]);
  return said.length ? inOrder(said) : null;
}

/** The CloudWatch alarms that tell a component when they change: quiet is how it should be. */
function toldBy(n: ArchNode): string | null {
  const alarms = (n.attrs as { told_by_alarms?: string[] } | null)?.told_by_alarms ?? [];
  if (!alarms.length) return null;
  return alarms.length === 1 ? `Told by the alarm ${alarms[0]}.` : `Told by ${alarms.length} alarms.`;
}

type Part = [verb: string, reached: Reached[]];

/** Said as one with the verb after it, about the same component: reading and writing one table is one thing to know. */
const BOTH: Record<string, string> = { Reads: "Reads and writes", "Written by": "Read and written by" };

function together(parts: Part[]): Part[] {
  const out: Part[] = [];
  for (let i = 0; i < parts.length; i++) {
    const [verb, reached] = parts[i];
    if (!BOTH[verb]) {
      out.push(parts[i]);
      continue;
    }
    const [next, others] = parts[++i];
    const isIn = (rs: Reached[]) => (r: Reached) => rs.some((o) => o.node.id === r.node.id && o.iam === r.iam);
    const both = reached.filter(isIn(others));
    const alone = (rs: Reached[]) => rs.filter((r) => !isIn(both)(r));
    out.push([BOTH[verb], both], [verb, alone(reached)], [next, alone(others)]);
  }
  return out;
}

/** The secrets a component reads and the keys that encrypt it: how it is set up, not boxes on the diagram. `byIam`: those IAM only allows. */
export function setupOf(ix: Index, id: string): { secrets: ArchNode[]; keys: ArchNode[]; byIam: Set<string> } {
  const outs = ix.out.get(id) ?? [];
  const to = (kind: ArchEdge["kind"]) =>
    outs
      .filter((e) => e.kind === kind)
      .map((e) => ix.byId.get(e.to))
      .filter((n): n is ArchNode => !!n);
  return { secrets: to("uses_secret"), keys: to("encrypted_with"), byIam: new Set(outs.filter(permissionOnly).map((e) => e.to)) };
}

/** What uses a key, a secret or a role, in one sentence. */
function setupFor(ix: Index, id: string): Said | null {
  const by = (kind: ArchEdge["kind"]): Reached[] =>
    (ix.inc.get(id) ?? []).filter((e) => e.kind === kind).flatMap((e) => {
      const node = ix.byId.get(e.from);
      return node ? [{ node, iam: permissionOnly(e) }] : [];
    });
  const parts: Part[] = [
    ["Encrypts", by("encrypted_with")],
    ["Used by", by("uses_secret")],
    ["Assumed by", by("assumes_role")],
  ];
  const said = parts.filter(([, reached]) => reached.length).map(([verb, reached]): Said => [`${verb} `, ...names(once(reached), true), "."]);
  return said.length ? inOrder(said) : null;
}

/** What a security group guards and what it lets in: "Guards checkout-alb. Lets in tcp 443 from the internet." */
function guards(ix: Index, sg: ArchNode): Said | null {
  const guarded = guardedBy(ix, sg.id);
  const guarding: Said = guarded.length ? ["Guards ", ...names(guarded.map((node) => ({ node, iam: false })), false), "."] : ["Guards nothing the scan read."];
  const rules = letsIn(ix, sg);
  return inOrder(rules ? [guarding, [rules]] : [guarding]);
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
