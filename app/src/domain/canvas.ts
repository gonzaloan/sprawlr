// The account as one AWS architecture diagram: containers (AWS Cloud > Region > VPC > subnet tier),
// the components in them, and one line per pair of components. Flows are numbered steps on it.
// Placement and wording only: every fact comes from the snapshot.
import { architectureOf, type ZoneNote } from "./architecture";
import { RANK, inEnv, shown, strength, type Index } from "./graph";
import { everythingView, hopVerb, type ViewNode } from "./views";
import { EDGE_VERB, kindInfo, layerOf, pluralOf } from "./vocabulary";
import type { ArchEdge, ArchNode, Changes, EvidenceKind, Flow, Insights, Lifecycle } from "./types";
import type { Place } from "./location";

export type BoxKind = "cloud" | "region" | "vpc" | "public" | "private" | "subnets";

export interface CanvasBox {
  kind: "box";
  id: string;
  box: BoxKind;
  label: string;
  detail?: string;
  children: CanvasItem[];
}

export interface CanvasTile {
  kind: "tile";
  id: string;
  node: ArchNode;
  /** "Multi-AZ", "2 AZs": how many zones it is configured to span, where that is worth saying. */
  zones?: string;
  /** Shared network plumbing (a NAT gateway), drawn in the VPC that uses it. */
  shared?: boolean;
}

/** Several components of one kind in one container, drawn as one tile until opened. */
export interface CanvasGroup {
  kind: "group";
  id: string;
  label: string;
  members: ArchNode[];
}

export type CanvasItem = CanvasBox | CanvasTile | CanvasGroup;

export interface CanvasLine {
  id: string;
  from: string;
  to: string;
  verbs: string[];
  /** It happens later, through a queue, a topic or an event: nobody waits for it. */
  later: boolean;
  evidence: EvidenceKind;
  /** Known only from IAM: never drawn like a configured connection. */
  iamOnly: boolean;
}

export interface CanvasModel {
  roots: CanvasItem[];
  lines: CanvasLine[];
  /** Where each resource is drawn: its own tile, or the group it is in. */
  drawnAs: Map<string, string>;
}

export interface CanvasOptions {
  env: string | null;
  /** Their steps are always drawn, even the hops the scan knows only from IAM. */
  flows: Flow[];
  /** Groups the person opened. */
  expanded?: ReadonlySet<string>;
  /** Resources that must have their own tile (a flow's, a selection's): their groups open. */
  open?: ReadonlySet<string>;
  /** Draw every connection allowed only by IAM, not just those of resources known no other way. */
  iamOnly?: boolean;
}

/** More of one kind than this in one container collapse into a single tile. */
export const GROUP_ABOVE = 6;

export interface FlowStep {
  n: number;
  from: string;
  to: string;
  verb: string;
  later: boolean;
  stage: number;
  evidence: EvidenceKind;
}

export type Highlight = { flow: Flow; steps: FlowStep[] } | { app: string } | { node: string } | { nodes: string[] };

const pairId = (from: string, to: string) => `${from}>${to}`;

function zoneChip(note: ZoneNote | undefined): string | undefined {
  if (!note) return undefined;
  return note.zones ? undefined : note.label;
}

/** "7 Lambda functions", "7 EventBridge buses", "7 Step Functions state machines". */
export const groupLabel = (count: number, kind: string): string => `${count} ${pluralOf(kind)}`;

/**
 * How a connection reads on a diagram: a consumer reading a queue or subscribing to a topic is
 * drawn as the queue delivering to it, later; an upload notifying a queue happens later too.
 */
function asDrawn(ix: Index, e: ArchEdge): { from: string; to: string; verb: string; later: boolean } {
  const from = ix.byId.get(e.from);
  const to = ix.byId.get(e.to);
  const fromQueue = (n: ArchNode | undefined) => !!n && layerOf(n) === "integration";
  if (e.kind === "subscribes" || (e.kind === "reads" && fromQueue(to))) return { from: e.to, to: e.from, verb: "delivers to", later: true };
  const notification = e.kind === "publishes" && !!from && layerOf(from) === "data";
  const handedOn = fromQueue(from) && from!.kind.type !== "state_machine";
  return { from: e.from, to: e.to, verb: EDGE_VERB[e.kind], later: notification || handedOn };
}

function edgeBetween(ix: Index, from: string, to: string, kind?: ArchEdge["kind"]): ArchEdge | undefined {
  const match = (e: ArchEdge, end: string) => e.to === end && (!kind || e.kind === kind);
  return (ix.out.get(from) ?? []).find((e) => match(e, to)) ?? (ix.out.get(to) ?? []).find((e) => match(e, from));
}

/** A flow's steps in reading order: the internet's request, what answers the caller, then what follows. */
export function flowSteps(ix: Index, f: Flow): FlowStep[] {
  const hops = [...f.hops]
    .sort((a, b) => a.stage - b.stage)
    .map((h) => {
      const e = edgeBetween(ix, h.from, h.to, h.kind);
      return { from: h.from, to: h.to, verb: hopVerb(h), later: h.mode === "async", stage: h.stage, evidence: e ? strength(e) : h.inferred ? ("permitted" as const) : ("declared" as const) };
    });
  const internet = f.trigger === "internet" ? ix.snap.nodes.find((n) => n.kind.type === "internet") : undefined;
  const first = internet ? edgeBetween(ix, internet.id, f.entry) : undefined;
  const all = internet ? [{ from: internet.id, to: f.entry, verb: "routes to", later: false, stage: 0, evidence: first ? strength(first) : ("declared" as const) }, ...hops] : hops;
  return all.map((s, i) => ({ ...s, n: i + 1 }));
}

/** What a group of a flow's steps is called. */
export function stageLabel(f: Flow, stage: number): string {
  if (f.trigger === "event") return stage <= 1 ? "When data arrives" : stage === 2 ? "Then" : "Later still";
  return stage === 0 ? "Answers the caller" : stage === 1 ? "Then, in the background" : "Later still";
}

export function canvasModel(ix: Index, { env, flows, expanded = new Set(), open = new Set(), iamOnly = false }: CanvasOptions): CanvasModel {
  const arch = architectureOf(ix, everythingView(ix, env, iamOnly), { env });
  const drawnAs = new Map<string, string>();

  // IAM roles, keys and secrets are how a component is set up, not boxes on the diagram.
  const tile = (v: ViewNode, note?: ZoneNote): CanvasTile | null => {
    const n = v.node!;
    if (layerOf(n) === "identity" || drawnAs.has(n.id)) return null;
    drawnAs.set(n.id, n.id);
    return { kind: "tile", id: n.id, node: n, ...(zoneChip(note) ? { zones: zoneChip(note) } : {}), ...(v.role === "neighbor" && !n.app ? { shared: true } : {}) };
  };

  const collapse = (container: string, items: (CanvasItem | null)[]): CanvasItem[] => {
    const present = items.filter((i): i is CanvasItem => i !== null);
    const byType = new Map<string, CanvasTile[]>();
    for (const i of present) if (i.kind === "tile") byType.set(i.node.kind.type, [...(byType.get(i.node.kind.type) ?? []), i]);
    const out: CanvasItem[] = [];
    const done = new Set<string>();
    for (const i of present) {
      if (i.kind !== "tile") {
        out.push(i);
        continue;
      }
      const same = byType.get(i.node.kind.type)!;
      const id = `group:${container}:${i.node.kind.type}`;
      const stays = same.length <= GROUP_ABOVE || expanded.has(id) || same.some((t) => open.has(t.id));
      if (stays) out.push(i);
      else if (!done.has(id)) {
        done.add(id);
        same.forEach((t) => drawnAs.set(t.id, id));
        out.push({ kind: "group", id, label: groupLabel(same.length, kindInfo(i.node).label), members: same.map((t) => t.node) });
      }
    }
    return out;
  };

  const box = (id: string, kind: BoxKind, label: string, detail: string | undefined, children: (CanvasItem | null)[]): CanvasBox | null => {
    const items = collapse(id, children);
    return items.length ? { kind: "box", id, box: kind, label, ...(detail ? { detail } : {}), children: items } : null;
  };

  const regions = arch.regions.map((r) => {
    const rid = `box:region:${r.region}`;
    return box(rid, "region", r.region ? `Region ${r.region}` : "Region not known", undefined, [
      ...r.vpcs.map((p) =>
        box(`box:vpc:${p.vpc.id}`, "vpc", `VPC ${p.vpc.name}`, (p.vpc.attrs as { cidr?: string } | null)?.cidr, [
          ...p.tiers.map((t) =>
            box(
              `box:tier:${p.vpc.id}:${t.kind}`,
              t.kind,
              t.label,
              p.zones.length ? p.zones.join(" · ") : undefined,
              t.placed.filter((x) => !x.continued).map((x) => tile(x.item, x.note)),
            ),
          ),
          // AWS puts everything in a VPC in a subnet: when the scan didn't read which, say so.
          box(`box:tier:${p.vpc.id}:unread`, "subnets", "Subnets not read", undefined, p.loose.map((l) => tile(l.item, l.note))),
        ]),
      ),
      ...r.services.flatMap((g) => g.items.map((v) => tile(v))),
    ]);
  });
  const account = ix.snap.nodes.find((n) => n.account)?.account;
  const cloud = box("box:cloud", "cloud", "AWS Cloud", account ? `account ${account}` : undefined, [...arch.edge.map((v) => tile(v)), ...regions]);
  const roots = collapse("root", [...arch.users.map((v) => tile(v)), cloud, ...arch.outside.map((v) => tile(v))]);

  // Each pair's ways of talking, with the evidence of each, so IAM-only reach never rides on a configured line.
  const pairs = new Map<string, { from: string; to: string; ways: Map<string, { later: boolean; evidence: EvidenceKind }> }>();
  const add = (fromId: string, toId: string, verb: string, later: boolean, evidence: EvidenceKind) => {
    const from = drawnAs.get(fromId);
    const to = drawnAs.get(toId);
    if (!from || !to || from === to) return;
    const id = pairId(from, to);
    const p = pairs.get(id) ?? pairs.set(id, { from, to, ways: new Map() }).get(id)!;
    const w = p.ways.get(verb);
    if (!w) p.ways.set(verb, { later, evidence });
    else {
      w.later = w.later && later;
      if (RANK[evidence] > RANK[w.evidence]) w.evidence = evidence;
    }
  };
  for (const e of ix.snap.edges) {
    if (e.kind === "network_reachable" || !shown(ix, e, iamOnly)) continue;
    const d = asDrawn(ix, e);
    add(d.from, d.to, d.verb, d.later, strength(e));
  }
  // A flow's hops are always drawn, on the line between the pair whichever way it is read.
  const drawn = (a: string, b: string) => pairs.has(pairId(a, b)) || pairs.has(pairId(b, a));
  for (const f of flows) for (const s of flowSteps(ix, f)) if (!drawn(drawnAs.get(s.from) ?? "", drawnAs.get(s.to) ?? "")) add(s.from, s.to, s.verb, s.later, s.evidence);

  const lines: CanvasLine[] = [];
  for (const [id, p] of pairs) {
    const ways = [...p.ways.entries()];
    const configured = ways.filter(([, w]) => w.evidence !== "permitted");
    const allowed = ways.filter(([, w]) => w.evidence === "permitted");
    const main = configured.length ? configured : allowed;
    const evidence = main.reduce<EvidenceKind>((best, [, w]) => (RANK[w.evidence] > RANK[best] ? w.evidence : best), "permitted");
    const verbs = [...main.map(([v]) => v), ...(configured.length && iamOnly ? allowed.map(([v]) => `${v} (allowed by IAM)`) : [])];
    lines.push({ id, from: p.from, to: p.to, verbs, later: main.every(([, w]) => w.later), evidence, iamOnly: !configured.length });
  }
  return { roots, lines, drawnAs };
}

/** The line a step travels: drawn its way, or the other way when the diagram reads it reversed. */
function lineOf(m: CanvasModel, s: { from: string; to: string }): CanvasLine | undefined {
  const a = m.drawnAs.get(s.from);
  const b = m.drawnAs.get(s.to);
  if (!a || !b) return undefined;
  return m.lines.find((l) => l.from === a && l.to === b) ?? m.lines.find((l) => l.from === b && l.to === a);
}

/** Each line's step numbers, for the badges on a flow's arrows. */
export function stepBadges(m: CanvasModel, steps: FlowStep[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const s of steps) {
    const l = lineOf(m, s);
    if (l) out.set(l.id, [...(out.get(l.id) ?? []), s.n]);
  }
  return out;
}

/** What to select for a resource: its tile or group, or for a role, key or secret the components that use it. */
export function drawnFor(m: CanvasModel, ix: Index, id: string): string[] {
  const own = m.drawnAs.get(id);
  if (own) return [own];
  const around = [...(ix.inc.get(id) ?? []).map((e) => e.from), ...(ix.out.get(id) ?? []).map((e) => e.to)];
  return [...new Set(around.map((x) => m.drawnAs.get(x)).filter((x): x is string => !!x))];
}

/** What stays lit: a flow's path, an app's components and what they talk to, or one component's. */
export function litBy(m: CanvasModel, ix: Index, h: Highlight | null): { tiles: Set<string>; lines: Set<string>; soft?: Set<string> } | null {
  if (!h) return null;
  if ("flow" in h) {
    const tiles = new Set<string>();
    const lines = new Set<string>();
    for (const s of h.steps) {
      [s.from, s.to].forEach((id) => m.drawnAs.has(id) && tiles.add(m.drawnAs.get(id)!));
      const l = lineOf(m, s);
      if (l) lines.add(l.id);
    }
    return { tiles, lines };
  }
  // A set of components (what needs attention, what is unused): their own tiles, not what they talk to.
  if ("nodes" in h) return { tiles: new Set(h.nodes.filter((id) => m.drawnAs.has(id)).map((id) => m.drawnAs.get(id)!)), lines: new Set() };
  const ids = "app" in h ? ix.snap.nodes.filter((n) => n.app?.value === h.app).flatMap((n) => drawnFor(m, ix, n.id)) : drawnFor(m, ix, h.node);
  const seed = new Set(ids);
  const tiles = new Set(seed);
  const lines = new Set<string>();
  for (const l of m.lines)
    if (seed.has(l.from) || seed.has(l.to)) {
      tiles.add(l.from);
      tiles.add(l.to);
      lines.add(l.id);
    }
  // An app's own components are lit fully; what they talk to, softly.
  return "app" in h ? { tiles, lines, soft: new Set([...tiles].filter((t) => !seed.has(t))) } : { tiles, lines };
}

/** The connections a line draws, and the flows that travel it: what a click on the line explains. */
/** The line a connection of the account is drawn on, if it is drawn (a queue's read is its delivery). */
export function lineFor(m: CanvasModel, ix: Index, e: ArchEdge): string | null {
  const d = asDrawn(ix, e);
  return m.lines.find((l) => l.from === m.drawnAs.get(d.from) && l.to === m.drawnAs.get(d.to))?.id ?? null;
}

export function connectionOf(m: CanvasModel, ix: Index, lineId: string): { line: CanvasLine; edges: ArchEdge[]; flows: Flow[] } | null {
  const line = m.lines.find((l) => l.id === lineId);
  if (!line) return null;
  const edges = ix.snap.edges.filter((e) => {
    if (e.kind === "network_reachable") return false;
    const d = asDrawn(ix, e);
    return m.drawnAs.get(d.from) === line.from && m.drawnAs.get(d.to) === line.to;
  });
  const flows = (ix.snap.insights?.flows ?? []).filter((f) => flowSteps(ix, f).some((s) => lineOf(m, s)?.id === lineId));
  return { line, edges, flows };
}

export interface TileSignal {
  level?: "high" | "medium";
  change?: "new" | "changed";
}

/** What each tile flags: how urgent what it is about is, and whether it is new or changed since the last scan. */
export function tileSignals(m: CanvasModel, ix: Index, items: { priority: "high" | "medium" | "low"; nodes: string[] }[], changes: Changes | null | undefined): Map<string, TileSignal> {
  const out = new Map<string, TileSignal>();
  const put = (id: string, s: TileSignal) => {
    for (const d of drawnFor(m, ix, id)) out.set(d, { ...out.get(d), ...s });
  };
  for (const x of [...items].reverse()) if (x.priority !== "low") x.nodes.forEach((id) => put(id, { level: x.priority as "high" | "medium" }));
  for (const n of ix.snap.nodes) if (n.health === "alarm") put(n.id, { level: "high" });
  for (const r of changes?.rows ?? []) {
    if (!r.id) continue;
    if (r.tag === "new") put(r.id, { change: "new" });
    else if (r.tag === "changed" || r.tag === "health") put(r.id, { change: "changed" });
  }
  return out;
}

/** The flows of the environment shown; flows that run in no particular one always show. */
export const flowsIn = (flows: Flow[], env: string | null): Flow[] => flows.filter((f) => env === null || f.env === null || f.env === env);

/** What looks unused in the environment shown. */
export function unusedIn(ix: Index, ins: Insights, env: string | null): Lifecycle[] {
  return ins.lifecycle.filter((l) => {
    const n = ix.byId.get(l.node);
    return !!n && inEnv(n, env);
  });
}

/** The group a tile id names, if it is one. */
export function groupOf(m: CanvasModel, id: string): CanvasGroup | undefined {
  const find = (items: CanvasItem[]): CanvasGroup | undefined => {
    for (const i of items) {
      if (i.kind === "group" && i.id === id) return i;
      if (i.kind === "box") {
        const g = find(i.children);
        if (g) return g;
      }
    }
    return undefined;
  };
  return find(m.roots);
}

export interface FlowErrors {
  /** Errors a day by component, from the flow's logs. */
  at: Map<string, number>;
  /** The most common message at each component. */
  top: Map<string, { message: string; count: number }>;
  /** Errors a day no pattern read from the logs explains. */
  unattributed: number;
  /** Where most of them are. */
  worst: [string, number] | null;
  /** Whether the caller waits on the component with the most errors. */
  worstAnswers: boolean;
  /** Components that answer the caller and have errors: what the caller sees. */
  callerSees: [string, number][];
  /** Steps that land on a component with errors. */
  failingSteps: Set<number>;
}

/** Where a flow's errors are, and which of them the caller sees. */
export function flowErrors(f: Flow, steps: FlowStep[]): FlowErrors {
  const at = new Map<string, number>();
  const top = new Map<string, { message: string; count: number }>();
  for (const e of f.top_errors ?? []) {
    at.set(e.node, (at.get(e.node) ?? 0) + e.count);
    if (!top.has(e.node) || top.get(e.node)!.count < e.count) top.set(e.node, { message: e.message, count: e.count });
  }
  const explained = [...at.values()].reduce((a, b) => a + b, 0);
  const worst = [...at.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  const answers = new Set(steps.filter((s) => s.stage === 0).map((s) => s.to));
  return {
    at,
    top,
    unattributed: Math.max(0, f.errors_24h - explained),
    worst,
    worstAnswers: !!worst && answers.has(worst[0]),
    callerSees: [...at.entries()].filter(([id]) => answers.has(id)),
    failingSteps: new Set(steps.filter((s) => at.has(s.to)).map((s) => s.n)),
  };
}

/** What the diagram frames for a place: a flow's components, an app's, or else the internet and the AWS Cloud. */
export function frameFor(m: CanvasModel, ix: Index, place: Place, steps: FlowStep[]): string[] | null {
  const drawn = (ids: string[]) => [...new Set(ids.flatMap((id) => drawnFor(m, ix, id)))];
  // The whole account: what runs in AWS and who reaches it, close enough to read; third parties
  // around it are a pan away. What is probably not needed is dimmed in that same frame.
  const account = m.roots.filter((r) => r.id === "box:cloud" || (r.kind === "tile" && r.node.kind.type === "internet")).map((r) => r.id);
  const ids =
    place.kind === "flow"
      ? drawn(steps.flatMap((s) => [s.from, s.to]))
      : place.kind === "app"
        ? drawn(ix.snap.nodes.filter((n) => n.app?.value === place.name).map((n) => n.id))
        : account;
  return ids.length ? ids : null;
}

/**
 * When a component whose errors the caller sees depends directly on the component that reaches its
 * limit first, the two facts are one story: say which and how.
 */
export function pressure(ix: Index, errors: FlowErrors, weakest: string): { node: string; verb: string } | null {
  for (const [id] of errors.callerSees) {
    const e = (ix.out.get(id) ?? []).find((x) => x.to === weakest && x.kind !== "network_reachable");
    if (e) return { node: id, verb: EDGE_VERB[e.kind] };
  }
  return null;
}
