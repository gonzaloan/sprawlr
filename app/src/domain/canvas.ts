// The account as one AWS architecture diagram: containers (AWS Cloud > Region > VPC > subnet tier, or
// its apps when nothing runs in a VPC or its network would hide them), the components in them, and one
// line per pair of components.
// Flows are numbered steps on it.
// Placement and wording only: every fact comes from the snapshot.
import { architectureOf, type Architecture, type RegionPlan, type VpcPlan, type ZoneNote } from "./architecture";
import { RANK, dependents, envChoices, guardedBy, inEnvOf, otherEnv, shown, strength, type Index } from "./graph";
import { everythingView, hopVerb, type ViewNode } from "./views";
import { SETUP_KINDS, displayName, edgeVerbTo, groupLabel, inSentence, kindInfo, layerOf, nameWithin } from "./vocabulary";
import type { ArchEdge, ArchNode, Changes, EvidenceKind, Flow, Insights, Lifecycle } from "./types";
import type { Place } from "./location";
import { fmtCount } from "./format";
import { logErrorsOf } from "./signals";

export type BoxKind = "cloud" | "region" | "vpc" | "public" | "private" | "subnets" | "app" | "unread";

export interface CanvasBox {
  kind: "box";
  id: string;
  box: BoxKind;
  label: string;
  detail?: string;
  /** The app it holds, when it is an app's box: its name opens it. */
  app?: string;
  children: CanvasItem[];
}

export interface CanvasTile {
  kind: "tile";
  id: string;
  node: ArchNode;
  /** "Multi-AZ", "2 AZs": how many zones it is configured to span, or the region it is in, where that is worth saying. */
  zones?: string;
  /** Shared network plumbing (a NAT gateway), drawn in the VPC that uses it. */
  shared?: boolean;
}

/** Several components of one container drawn as one tile: its panel lists them. */
export interface CanvasGroup {
  kind: "group";
  id: string;
  label: string;
  members: ArchNode[];
  /** Nothing connects them: what the tile says of them. */
  loose?: boolean;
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
  /** The environment drawn; null for all of them. */
  env: string | null;
  roots: CanvasItem[];
  lines: CanvasLine[];
  /** Where each resource is drawn: its own tile, or the group it is in. */
  drawnAs: Map<string, string>;
  /** What the diagram calls a component whose box already says part of its name (`nameOn`). */
  names: Map<string, string>;
}

/** A component by the name the diagram gives it, so a panel beside it and the diagram say the same. */
export const nameOn = (m: Pick<CanvasModel, "names">, n: ArchNode): string => m.names.get(n.id) ?? displayName(n);

/** A component as a panel about something of `app` names it: another app's by its whole name, which says whose it is. */
export const nameBeside = (m: Pick<CanvasModel, "names">, app: string | null) => (n: ArchNode): string => (n.app?.value === app ? nameOn(m, n) : displayName(n));

export interface CanvasOptions {
  env: string | null;
  /** Their steps are always drawn, even the hops the scan knows only from IAM. */
  flows: Flow[];
  /** Every component on its own tile, by region (a design being drawn). */
  whole?: boolean;
}

/** More of one kind than this in one container collapse into a single tile. */
export const GROUP_ABOVE = 6;
/** And more than this in one container that nothing connects, whatever their kind. */
export const LOOSE_ABOVE = 2;
/** The box of what no app is known for. */
export const NO_APP = "Not in an app";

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

/** A line is known by the two tiles it joins. */
export const pairId = (from: string, to: string) => `${from}>${to}`;

function zoneChip(note: ZoneNote | undefined): string | undefined {
  if (!note) return undefined;
  return note.zones ? undefined : note.label;
}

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
  return { from: e.from, to: e.to, verb: edgeVerbTo(e.kind, to?.kind.type), later: notification || handedOn };
}

export interface Talk {
  edge: ArchEdge;
  /** The component at the line's other end. */
  other: string;
  /** As the line says it: "reports-jobs delivers to reports-worker" is "delivers to", into the worker. */
  verb: string;
  way: "in" | "out";
  /** The other end's environment, when it is another than this component's. */
  env?: string;
}

/**
 * A component's connections as its lines say them, in the direction they are drawn: the queue
 * delivers to its reader. What only IAM allows, and the diagram leaves out, is apart.
 */
export function talksOf(ix: Index, id: string): { into: Talk[]; out: Talk[]; allowed: Talk[] } {
  // A connection to itself is both in and out: listed once.
  const talks = [...new Set([...(ix.inc.get(id) ?? []), ...(ix.out.get(id) ?? [])])]
    .filter((e) => !SETUP_KINDS.has(e.kind))
    .map((e): Talk => {
      const d = asDrawn(ix, e);
      const t: Talk = d.to === id ? { edge: e, other: d.from, verb: d.verb, way: "in" } : { edge: e, other: d.to, verb: d.verb, way: "out" };
      const env = otherEnv(ix, id, t.other);
      return env ? { ...t, env } : t;
    });
  const drawn = (t: Talk) => shown(ix, t.edge, false);
  return {
    into: talks.filter((t) => drawn(t) && t.way === "in"),
    out: talks.filter((t) => drawn(t) && t.way === "out"),
    allowed: talks.filter((t) => !drawn(t)),
  };
}

function edgeBetween(ix: Index, from: string, to: string, kind?: ArchEdge["kind"]): ArchEdge | undefined {
  const match = (e: ArchEdge, end: string) => e.to === end && (!kind || e.kind === kind);
  return (ix.out.get(from) ?? []).find((e) => match(e, to)) ?? (ix.out.get(to) ?? []).find((e) => match(e, from));
}

/**
 * Following a flow component by component, in the order of its list: the step that reaches this one
 * (none for what it starts from), and the ones before and after it. Null when the flow doesn't go through it.
 */
export function stopAt(steps: FlowStep[], id: string): { step: number | null; of: number; before: string | null; after: string | null } | null {
  const stops = [...new Set(steps.flatMap((s) => [s.from, s.to]))];
  const i = stops.indexOf(id);
  if (i < 0) return null;
  return { step: steps.find((s) => s.to === id)?.n ?? null, of: steps.at(-1)!.n, before: stops[i - 1] ?? null, after: stops[i + 1] ?? null };
}

/** Where a component is in a flow, in its panel: where it starts, or the step that reaches it; null when neither. */
export function placeInFlow(ix: Index, f: Flow, id: string): string | null {
  if (f.entry === id) return "starts here";
  const n = flowSteps(ix, f).find((x) => x.to === id)?.n;
  return n ? `step ${n}` : null;
}

/** A flow's steps in reading order: the internet's request, what answers the caller, then what follows. */
export function flowSteps(ix: Index, f: Flow): FlowStep[] {
  const hops = [...f.hops]
    .sort((a, b) => a.stage - b.stage)
    .map((h) => {
      const e = edgeBetween(ix, h.from, h.to, h.kind);
      return { from: h.from, to: h.to, verb: hopVerb(h, ix.byId.get(h.to)?.kind.type), later: h.mode === "async", stage: h.stage, evidence: e ? strength(e) : h.inferred ? ("permitted" as const) : ("declared" as const) };
    });
  const internet = f.trigger === "internet" ? ix.snap.nodes.find((n) => n.kind.type === "internet") : undefined;
  const first = internet ? edgeBetween(ix, internet.id, f.entry) : undefined;
  const all = internet ? [{ from: internet.id, to: f.entry, verb: "routes to", later: false, stage: 0, evidence: first ? strength(first) : ("declared" as const) }, ...hops] : hops;
  return all.map((s, i) => ({ ...s, n: i + 1 }));
}

/** Whether a flow hands work on to a queue or an event: only then has it a background to count. */
export const handsWorkOn = (steps: FlowStep[]) => steps.some((s) => s.stage > 0);

/** Which kinds of line and which changes the diagram shown has: a legend explains only those. */
export const legendKinds = (lines: CanvasLine[], signals: Iterable<TileSignal>) => ({
  ...changesIn([...signals]),
  waits: lines.some((l) => !l.later && !l.iamOnly),
  later: lines.some((l) => l.later && !l.iamOnly),
  iamOnly: lines.some((l) => l.iamOnly),
});

const changesIn = (signals: TileSignal[]) => ({
  isNew: signals.some((s) => s.change === "new"),
  changed: signals.some((s) => s.change === "changed"),
});

/** What a group of a flow's steps is called. */
export function stageLabel(f: Flow, stage: number): string {
  if (f.trigger === "event") return stage <= 1 ? "When data arrives" : stage === 2 ? "Then" : "Later still";
  // A schedule starts on its own: nobody waits for an answer.
  if (f.trigger === "self_started") return stage === 0 ? "When it runs" : stage === 1 ? "Then" : "Later still";
  return stage === 0 ? "Answers the caller" : stage === 1 ? "Then, in the background" : "Later still";
}

/** Less than this many errors a day, rounded, is none: nothing with fewer is marked. */
export const LEAST_ERRORS = 0.5;

/** Whether a flow has errors worth a mark: at least one a day (its share of a shared component's can be a sliver). */
export const hasErrors = (f: Flow) => f.errors_24h >= LEAST_ERRORS;

/** The components a line would join: all else is on the diagram on its own. */
function joinedIn(ix: Index, flows: Flow[], onDiagram: (id: string) => boolean): Set<string> {
  const out = new Set<string>();
  const join = (a: string, b: string) => {
    if (a !== b && onDiagram(a) && onDiagram(b)) out.add(a).add(b);
  };
  for (const e of ix.snap.edges) if (e.kind !== "network_reachable" && shown(ix, e, false)) join(e.from, e.to);
  for (const f of flows) for (const s of flowSteps(ix, f)) join(s.from, s.to);
  return out;
}

/** The components of each app, the biggest first; what has none last. */
function byApp(items: ViewNode[]): { app: string | null; items: ViewNode[] }[] {
  const apps = new Map<string | null, ViewNode[]>();
  for (const v of items) {
    const app = v.node?.app?.value ?? null;
    apps.set(app, [...(apps.get(app) ?? []), v]);
  }
  return [...apps.entries()]
    .map(([app, items]) => ({ app, items }))
    .sort((a, b) => Number(a.app === null) - Number(b.app === null) || b.items.length - a.items.length || (a.app ?? "").localeCompare(b.app ?? ""));
}

/** IAM roles, keys and secrets are how a component is set up, not boxes on the diagram. */
const isTile = (v: ViewNode) => !!v.node && layerOf(v.node) !== "identity";
const servicesOf = (r: RegionPlan) => r.services.flatMap((g) => g.items).filter(isTile);
/** What runs in a VPC, tier by tier, and what is in none of its subnets last. */
const inVpc = (p: VpcPlan): { item: ViewNode; note?: ZoneNote }[][] => [...p.tiers.map((t) => t.placed.filter((x) => !x.continued)), p.loose];
const vpcsOf = (arch: Architecture) => arch.regions.flatMap((r) => r.vpcs);
const severalApps = (items: ViewNode[]) => byApp(items).filter((g) => g.app !== null).length > 1;

/** Whether an account's network would draw components of different apps as one tile ("34 Lambda functions"). */
function mixesApps(arch: Architecture): boolean {
  const containers = [arch.edge, ...arch.regions.map(servicesOf), ...vpcsOf(arch).flatMap((p) => inVpc(p).map((tier) => tier.map((x) => x.item)))];
  return containers.some((items) => {
    const kinds = new Map<string, ViewNode[]>();
    for (const v of items.filter(isTile)) kinds.set(v.node!.kind.type, [...(kinds.get(v.node!.kind.type) ?? []), v]);
    return [...kinds.values()].some((same) => same.length > GROUP_ABOVE && severalApps(same));
  });
}

/**
 * Whether an account is drawn by its apps: with no VPC they are what it is made of, and in a big one
 * its network would pile up what each app has. The same in every environment with several apps, so
 * switching keeps the shape.
 */
function drawnByApp(ix: Index): boolean {
  const envs = envChoices(ix);
  const archs = (envs.length ? envs : [null]).map((env) => architectureOf(ix, everythingView(ix, env, false), { env }));
  return archs.every((a) => !vpcsOf(a).length) || archs.some(mixesApps);
}

export function canvasModel(ix: Index, { env, flows, whole = false }: CanvasOptions): CanvasModel {
  // Connections only IAM allows are drawn for components known no other way; a component's panel names the rest.
  const arch = architectureOf(ix, everythingView(ix, env, false), { env });
  const drawnAs = new Map<string, string>();
  const names = new Map<string, string>();

  const networked = vpcsOf(arch).flatMap((p) => inVpc(p).flat());
  const everything = [...arch.edge, ...networked.map((x) => x.item), ...arch.regions.flatMap(servicesOf)];
  const everyTile = new Set([...arch.users, ...arch.outside, ...everything].filter(isTile).map((v) => v.id));
  const joined = joinedIn(ix, flows, (id) => everyTile.has(id));

  const tile = (v: ViewNode, note?: ZoneNote): CanvasTile | null => {
    const n = v.node!;
    if (!isTile(v) || drawnAs.has(n.id)) return null;
    drawnAs.set(n.id, n.id);
    return { kind: "tile", id: n.id, node: n, ...(zoneChip(note) ? { zones: zoneChip(note) } : {}), ...(v.role === "neighbor" && !n.app ? { shared: true } : {}) };
  };

  // What repeats is one tile: a pile of what nothing connects, and more of one kind than read at a glance.
  const collapse = (container: string, items: (CanvasItem | null)[]): CanvasItem[] => {
    const present = items.filter((i): i is CanvasItem => i !== null);
    if (whole) return present;
    const foldable = present.filter((i): i is CanvasTile => i.kind === "tile");
    const loose = foldable.filter((t) => !joined.has(t.id));
    const folds = new Map<string, CanvasGroup>();
    const fold = (key: string, label: string, tiles: CanvasTile[], more: Partial<CanvasGroup> = {}) => {
      const id = `group:${container}:${key}`;
      const group: CanvasGroup = { kind: "group", id, label, members: tiles.map((t) => t.node), ...more };
      for (const t of tiles) {
        drawnAs.set(t.id, id);
        folds.set(t.id, group);
      }
    };
    if (loose.length > LOOSE_ABOVE) fold("loose", `${loose.length} not connected`, loose, { loose: true });
    const byType = new Map<string, CanvasTile[]>();
    for (const t of foldable) if (!folds.has(t.id)) byType.set(t.node.kind.type, [...(byType.get(t.node.kind.type) ?? []), t]);
    for (const [type, tiles] of byType) if (tiles.length > GROUP_ABOVE) fold(type, groupLabel(tiles.length, kindInfo(tiles[0].node).label), tiles);
    // Each group where its first component was.
    return [...new Set(present.map((i) => folds.get(i.id) ?? i))];
  };

  const box = (id: string, kind: BoxKind, label: string, detail: string | undefined, children: (CanvasItem | null)[]): CanvasBox | null => {
    const items = collapse(id, children);
    return items.length ? { kind: "box", id, box: kind, label, ...(detail ? { detail } : {}), children: items } : null;
  };

  // Drawn by app, each one's entry points, code and data are together.
  const notes = new Map(networked.map((x) => [x.item.id, x.note]));
  const inItsApp = (v: ViewNode, region: string | undefined): CanvasTile | null => {
    const t = tile(v, notes.get(v.id));
    if (!t) return null;
    // The cloud's name says the region of most: what is in another says so itself.
    const elsewhere = t.node.region && t.node.region !== region ? t.node.region : null;
    return { ...t, ...(elsewhere ? { zones: elsewhere } : {}) };
  };
  const appBoxes = (items: ViewNode[], region: string | undefined) =>
    byApp(items).map(({ app, items }) => {
      const tiles = items.map((v) => inItsApp(v, region));
      if (app) shortNames(app, tiles.flatMap((t) => t?.node ?? [])).forEach((name, id) => names.set(id, name));
      const drawn = box(`box:app:${app ?? ""}`, "app", app ?? NO_APP, undefined, tiles);
      return drawn && app ? { ...drawn, app } : drawn;
    });

  const isByApp = !whole && severalApps(everything) && drawnByApp(ix);
  const sizeOf = (r: RegionPlan) => servicesOf(r).length + r.vpcs.flatMap((p) => inVpc(p).flat()).length;
  const known = arch.regions.filter((r) => r.region).sort((a, b) => sizeOf(b) - sizeOf(a));

  const regions = (isByApp ? [] : arch.regions).map((r) => {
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
          box(`box:tier:${p.vpc.id}:unread`, "unread", "Subnet not known", "In this VPC; the scan doesn't read which of its subnets.", p.loose.map((l) => tile(l.item, l.note))),
        ]),
      ),
      ...servicesOf(r).map((v) => tile(v)),
    ]);
  });
  const account = ix.snap.nodes.find((n) => n.account)?.account;
  const cloudLabel = isByApp && known.length ? `AWS Cloud, ${known.length > 1 ? "mostly " : ""}${known[0].region}` : "AWS Cloud";
  const inCloud = isByApp ? appBoxes(everything, known[0]?.region) : [...arch.edge.map((v) => tile(v)), ...regions];
  const cloud = box("box:cloud", "cloud", cloudLabel, account ? `account ${account}` : undefined, inCloud);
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
    if (e.kind === "network_reachable" || !shown(ix, e, false)) continue;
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
    const verbs = main.map(([v]) => v);
    lines.push({ id, from: p.from, to: p.to, verbs, later: main.every(([, w]) => w.later), evidence, iamOnly: !configured.length });
  }
  return { env, roots, lines, drawnAs, names };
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

/** The tile of a component, of the group it is in, or of a group itself. */
const tileOf = (m: CanvasModel, id: string): string | undefined => m.drawnAs.get(id) ?? groupOf(m, id)?.id;

/** The components a resource is seen as: itself when it is drawn, or for a role, key or secret the ones that use it. */
function seenAs(m: CanvasModel, ix: Index, id: string): string[] {
  if (tileOf(m, id)) return [id];
  const drawn = (ids: string[]) => [...new Set(ids.filter((x) => m.drawnAs.has(x)))];
  // A security group is drawn as what it guards, not as what reaches it.
  if (ix.byId.get(id)?.kind.type === "security_group") {
    const guarded = drawn(guardedBy(ix, id).map((n) => n.id));
    if (guarded.length) return guarded;
  }
  return drawn([...(ix.inc.get(id) ?? []).map((e) => e.from), ...(ix.out.get(id) ?? []).map((e) => e.to)]);
}

/** What to select for a resource: its tile or group, or those of the components it is seen as. */
export const drawnFor = (m: CanvasModel, ix: Index, id: string): string[] => [...new Set(seenAs(m, ix, id).map((x) => tileOf(m, x)!))];

/** What stays lit: tiles and lines, and the tiles lit only softly (what an app's components talk to). */
export type Lighting = { tiles: Set<string>; lines: Set<string>; soft?: Set<string> };

/**
 * What a component opened over a place lights instead of the place, if anything: nothing while all it
 * stands for is lit by the place already; otherwise its own (a key, a role or a security group lights
 * everything it stands for), so the diagram never contradicts its panel. One drawn nowhere lights nothing.
 */
export function ownLight(m: CanvasModel, ix: Index, place: Lighting | null, selected: string | null): Lighting | null {
  if (!selected) return null;
  if (place && drawnFor(m, ix, selected).every((id) => place.tiles.has(id))) return null;
  const own = litBy(m, ix, { node: selected });
  return own && own.tiles.size ? own : null;
}

/** What stays lit: a flow's path, an app's components and what they talk to, or one component's. */
export function litBy(m: CanvasModel, ix: Index, h: Highlight | null): Lighting | null {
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
  if ("nodes" in h) return { tiles: new Set(h.nodes.map((id) => tileOf(m, id)).filter((x): x is string => !!x)), lines: new Set() };
  // What isn't drawn (a key, a secret, a role, a security group) lights what it stands for, and only that.
  if ("node" in h && !tileOf(m, h.node)) return { tiles: new Set(drawnFor(m, ix, h.node)), lines: new Set() };
  const ids = "app" in h ? ix.snap.nodes.filter((n) => n.app?.value === h.app && inEnvOf(ix, n, m.env)).flatMap((n) => drawnFor(m, ix, n.id)) : drawnFor(m, ix, h.node);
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

/** A line in the words its panel is titled with; one that stands for several connections, by its two ends. */
export function lineSaid(c: Connection, name: (id: string) => string): string {
  const [one, ...more] = c.said;
  return one && !more.length ? `${name(one.from)} ${one.verb} ${name(one.to)}` : `${name(c.line.from)} → ${name(c.line.to)}`;
}

/** The line a connection of the account is drawn on, if it is drawn (a queue's read is its delivery). */
export function lineFor(m: CanvasModel, ix: Index, e: ArchEdge): string | null {
  const d = asDrawn(ix, e);
  return m.lines.find((l) => l.from === m.drawnAs.get(d.from) && l.to === m.drawnAs.get(d.to))?.id ?? null;
}

export interface Connection {
  line: CanvasLine;
  edges: ArchEdge[];
  /** Each edge the way the diagram and a flow's steps say it: "reports-jobs delivers to reports-worker". */
  said: { edge: ArchEdge; from: string; verb: string; to: string }[];
  flows: Flow[];
  /** When only IAM allows the line: the component whose policy is all sprawlr knows of what it does. */
  onlyAllowedFor?: string;
}

export function connectionOf(m: CanvasModel, ix: Index, lineId: string): Connection | null {
  const line = m.lines.find((l) => l.id === lineId);
  if (!line) return null;
  const said = ix.snap.edges.flatMap((e) => {
    if (e.kind === "network_reachable") return [];
    const d = asDrawn(ix, e);
    return m.drawnAs.get(d.from) === line.from && m.drawnAs.get(d.to) === line.to ? [{ edge: e, from: d.from, verb: d.verb, to: d.to }] : [];
  });
  const edges = said.map((s) => s.edge);
  const flows = (ix.snap.insights?.flows ?? []).filter((f) => flowSteps(ix, f).some((s) => lineOf(m, s)?.id === lineId));
  const onlyAllowed = edges.length > 0 && edges.every((e) => strength(e) === "permitted");
  return { line, edges, said, flows, onlyAllowedFor: onlyAllowed ? edges[0].from : undefined };
}

/** How urgent what a component is flagged for is. */
export interface Flag {
  level: "high" | "medium";
  /** What that is about, in the words of the list. */
  why: string;
}

type Flagging = { priority: "high" | "medium" | "low"; title: string; nodes: string[] };

/** What each component is flagged for, as its tile is: the first the list says of it, or of a role, key or secret it uses. */
export function flagsOf(m: CanvasModel, ix: Index, items: Flagging[]): Map<string, Flag> {
  const out = new Map<string, Flag>();
  for (const { priority, title, nodes } of items) {
    if (priority === "low") continue;
    for (const id of nodes.flatMap((n) => [n, ...seenAs(m, ix, n)])) if (!out.has(id)) out.set(id, { level: priority, why: title });
  }
  return out;
}

/** The most urgent first. */
export const urgencyRank = (f: Flag | undefined): number => (f ? (f.level === "high" ? 0 : 1) : 2);

export interface TileSignal extends Partial<Flag> {
  change?: "new" | "changed";
}

/** What each tile flags: how urgent what it is about is, and whether it is new or changed since the last scan. */
export function tileSignals(m: CanvasModel, ix: Index, items: Flagging[], changes: Changes | null | undefined): Map<string, TileSignal> {
  const out = new Map<string, TileSignal>();
  const put = (id: string, s: TileSignal) => {
    for (const d of drawnFor(m, ix, id)) out.set(d, { ...out.get(d), ...s });
  };
  for (const x of [...items].reverse()) if (x.priority !== "low") x.nodes.forEach((id) => put(id, { level: x.priority as "high" | "medium", why: x.title }));
  for (const r of changes?.rows ?? []) {
    if (!r.id) continue;
    if (r.tag === "new") put(r.id, { change: "new" });
    else if (r.tag === "changed" || r.tag === "health") put(r.id, { change: "changed" });
  }
  return out;
}

/** The flows of the environment shown; flows that run in no particular one always show. */
export const flowsIn = (flows: Flow[], env: string | null): Flow[] => flows.filter((f) => env === null || f.env === null || f.env === env);

/** What looks unused, in the whole account: an unused resource is on nobody's mind, whatever environment is shown. */
export const unusedIn = (ix: Index, ins: Insights): Lifecycle[] => ins.lifecycle.filter((l) => ix.byId.has(l.node));

/** What an app's components are called inside its box, without the app's name. Two that would read the same keep their whole names. */
function shortNames(app: string, nodes: ArchNode[]): Map<string, string> {
  const wholeNames = new Map<string, Set<string>>();
  const short = (n: ArchNode) => nameWithin(app, displayName(n));
  for (const n of nodes) wholeNames.set(short(n), (wholeNames.get(short(n)) ?? new Set()).add(displayName(n)));
  return new Map(nodes.filter((n) => wholeNames.get(short(n))!.size === 1).map((n) => [n.id, short(n)]));
}

/** Unused resources of one kind, to read as one: "10 security groups", and why when it is the same for all. */
export interface UnusedKind {
  label: string;
  items: Lifecycle[];
  reason: string | null;
}

/** Unused resources by kind: what is billed first, then the most of a kind. */
export function unusedByKind(ix: Index, items: Lifecycle[]): UnusedKind[] {
  const kinds = new Map<string, Lifecycle[]>();
  for (const l of items) {
    const kind = kindInfo(ix.byId.get(l.node)!).label;
    kinds.set(kind, [...(kinds.get(kind) ?? []), l]);
  }
  const cost = (ls: Lifecycle[]) => ls.reduce((sum, l) => sum + (l.monthly_cost ?? 0), 0);
  return [...kinds.entries()]
    .sort(([, a], [, b]) => cost(b) - cost(a) || b.length - a.length)
    .map(([kind, ls]) => ({ label: ls.length === 1 ? kind : groupLabel(ls.length, kind), items: ls, reason: new Set(ls.map((l) => l.reason)).size === 1 ? ls[0].reason : null }));
}

/**
 * What is said over a list of unused resources: why, when they all look unused for the same `reason`,
 * so no row repeats it, with what to do about it as a `note`. What costs money is headed by that.
 */
export function unusedSaid(label: string, items: Lifecycle[]): { heading: string; note: string | null; reason: string | null } {
  const [reason, ...others] = new Set(items.map((l) => l.reason));
  if (others.length || items.some((l) => l.monthly_cost !== null)) return { heading: label, note: null, reason: null };
  const [heading, ...rest] = reason.split(". ");
  return { heading: heading.replace(/\.$/, ""), note: rest.join(". ") || null, reason };
}

/** What a group is made of, the most first: "8 DynamoDB tables, 3 S3 buckets". */
export function madeOf(members: ArchNode[]): string {
  const kinds = new Map<string, number>();
  for (const m of members) kinds.set(kindInfo(m).label, (kinds.get(kindInfo(m).label) ?? 0) + 1);
  return [...kinds.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, n]) => (n === 1 ? `1 ${inSentence(kind)}` : groupLabel(n, kind)))
    .join(", ");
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
  /** Errors a day the caller sees: the most any component on its path saw (one failure shows at each). */
  seen: number;
  /** The component the caller sees them at: the one on its path that saw the most. */
  seenAt: string | null;
  /** Errors the caller sees that start nowhere sprawlr can see on its path. */
  unexplained: number;
  /** Errors a day where nobody waits: the work handed on. */
  background: number;
  /** Where most of those are. */
  behind: [string, number] | null;
  /** Steps that land on a component with errors. */
  failingSteps: Set<number>;
  /** Where its work runs but no errors can be counted: what answers the caller, and the rest. */
  unmeasured: { caller: string[]; background: string[] };
}

/** Where a flow's errors are, and which of them the caller sees. */
export function flowErrors(f: Flow, steps: FlowStep[]): FlowErrors {
  const at = new Map<string, number>();
  const top = new Map<string, { message: string; count: number }>();
  for (const e of f.top_errors ?? []) {
    at.set(e.node, (at.get(e.node) ?? 0) + e.count);
    if (!top.has(e.node) || top.get(e.node)!.count < e.count) top.set(e.node, { message: e.message, count: e.count });
  }
  // Each component's count, when the scan has it, metrics included (a load balancer's 5xx): the
  // logs then only say what the errors were.
  if (f.errors_at) {
    at.clear();
    for (const e of f.errors_at) at.set(e.node, e.count);
  }
  const explained = f.errors_at ? f.errors_24h : [...at.values()].reduce((a, b) => a + b, 0);
  const worst = [...at.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  // Only a request has a caller waiting: a schedule's or an event's errors are all in the background.
  const answers = new Set(f.trigger === "internet" ? [f.entry, ...steps.filter((s) => s.stage === 0).map((s) => s.to)] : []);
  const byCount = (list: [string, number][]) => [...list].sort((a, b) => b[1] - a[1]);
  const callerSees = [...at.entries()].filter(([id]) => answers.has(id));
  const behindList = byCount([...at.entries()].filter(([id]) => !answers.has(id)));
  // One failure on the caller's path shows at each component it crosses: the caller sees the most
  // any of them saw, and the others' are part of it.
  const [seenAt, seen] = byCount(callerSees)[0] ?? [null, 0];
  const started = callerSees.filter(([id]) => id !== seenAt).reduce((a, [, n]) => a + n, 0);
  return {
    at,
    top,
    unattributed: Math.max(0, f.errors_24h - explained),
    worst,
    worstAnswers: !!worst && answers.has(worst[0]),
    callerSees,
    seen,
    seenAt,
    unexplained: seenAt ? Math.max(0, seen - started) : 0,
    background: behindList.reduce((a, [, n]) => a + n, 0),
    behind: behindList[0] ?? null,
    failingSteps: new Set(steps.filter((s) => at.has(s.to)).map((s) => s.n)),
    unmeasured: {
      caller: (f.unmeasured ?? []).filter((id) => answers.has(id)),
      background: (f.unmeasured ?? []).filter((id) => !answers.has(id)),
    },
  };
}

/**
 * What a component's error lines mostly say, and how many of them do when it isn't all. Lines are
 * counted against lines: one failure can log several, so its errors are another number.
 */
export function mostCommon(n: ArchNode | undefined): { message: string; share: string | null } | null {
  const logs = n && logErrorsOf(n);
  const top = logs?.patterns[0];
  if (!top) return null;
  return { message: top.message, share: top.count < logs!.total ? `${fmtCount(top.count)} of ${fmtCount(logs!.total)} error lines` : null };
}

/** What stops working if `id` fails, of what the diagram draws. */
export function breaksOnDiagram(m: CanvasModel, ix: Index, id: string): string[] {
  return dependents(ix, id).sure.filter((x) => m.drawnAs.has(x));
}

/** What might stop too: IAM lets it use `id`, and nothing shows that it does. */
export function mightBreak(m: CanvasModel, ix: Index, id: string): string[] {
  return dependents(ix, id).might.filter((x) => m.drawnAs.has(x));
}

/**
 * What a failure of these components (one, and what it breaks) does to each flow: it stops when it
 * can't go on without one; it goes on in part when they only come later. It might stop when what ties
 * them to it is only what IAM allows, or when `might`, which might fail with them, is on its way.
 */
export function flowsHit(ix: Index, flows: Flow[], failing: string[], might: string[] = []): { stops: Flow[]; mightStop: Flow[]; partly: Flow[] } {
  const hit = (f: Flow, ids: string[], counts: (s: FlowStep) => boolean) => ids.some((id) => neededBy(ix, f, counts).has(id));
  const stops = flows.filter((f) => hit(f, failing, (s) => s.evidence !== "permitted"));
  const mightStop = flows.filter((f) => !stops.includes(f) && hit(f, [...failing, ...might], () => true));
  return { stops, mightStop, partly: flows.filter((f) => !stops.includes(f) && !mightStop.includes(f) && failing.some((id) => f.nodes.includes(id))) };
}

/** What a flow can't go on without: what answers its caller, or, when an event starts it and nobody waits, all of it up to the first component that does its work. */
function neededBy(ix: Index, f: Flow, counts: (s: FlowStep) => boolean): Set<string> {
  const steps = flowSteps(ix, f);
  const working = steps.filter((s) => layerOf(ix.byId.get(s.to)!) === "compute").map((s) => s.stage);
  const last = f.trigger === "event" ? Math.min(...working) : 0;
  return new Set([f.entry, ...steps.filter((s) => s.stage <= last && counts(s)).map((s) => s.to)]);
}

const tilesOf = (m: CanvasModel, ix: Index, ids: string[]) => new Set(ids.flatMap((x) => drawnFor(m, ix, x)));

/** The tiles ringed for what breaks: those of what the panel says stops, so the count and the rings agree. */
export const breakingTiles = (m: CanvasModel, ix: Index, id: string) => tilesOf(m, ix, breaksOnDiagram(m, ix, id));

/** The tiles lit beside them, without a ring: what might stop. */
export const mightBreakTiles = (m: CanvasModel, ix: Index, id: string) => tilesOf(m, ix, mightBreak(m, ix, id));

/** A component of a flow whose errors are counted with another flow, one whose runs bring most of them. */
export interface ChargedElsewhere {
  node: string;
  /** The flow charged the most of them, and how many. */
  flow: string;
  count: number;
  /** All the component's errors a day, across flows. */
  total: number;
  /** How many times as often that flow runs as this one, when both are counted. */
  oftener: number | null;
}

/**
 * The components `f` goes through whose errors are counted with other flows: said in its panel, so
 * a component's alarm on the diagram doesn't contradict the flow's numbers.
 */
export function chargedElsewhere(f: Flow, flows: Flow[]): ChargedElsewhere[] {
  const own = new Set((f.errors_at ?? []).filter((e) => e.count >= LEAST_ERRORS).map((e) => e.node));
  return f.nodes.flatMap((node) => {
    if (own.has(node)) return [];
    const charged = flows
      .filter((o) => o.id !== f.id)
      .flatMap((o) => (o.errors_at ?? []).filter((e) => e.node === node && e.count >= LEAST_ERRORS).map((e) => ({ o, count: e.count })))
      .sort((a, b) => b.count - a.count);
    if (!charged.length) return [];
    const { o, count } = charged[0];
    const total = charged.reduce((a, c) => a + c.count, 0) + ((f.errors_at ?? []).find((e) => e.node === node)?.count ?? 0);
    const oftener = o.runs_24h && f.runs_24h ? o.runs_24h / f.runs_24h : null;
    return [{ node, flow: o.name, count, total, oftener }];
  });
}

/** Of these tiles, the ones in the AWS Cloud: not the internet, nor a third party. */
export function inTheCloud(m: CanvasModel, ids: string[]): string[] {
  const outside = new Set(m.roots.filter((r) => r.kind !== "box").map((r) => r.id));
  return ids.filter((id) => !outside.has(id));
}

/** What the diagram frames for a place: a flow's components, an app's, or else the internet and the AWS Cloud. */
export function frameFor(m: CanvasModel, ix: Index, place: Place, steps: FlowStep[]): string[] | null {
  const drawn = (ids: string[]) => [...new Set(ids.flatMap((id) => drawnFor(m, ix, id)))];
  // The whole account: who reaches it, what runs in AWS and the third parties it calls, so nothing
  // sits cut at an edge. What is probably not needed is dimmed in that same frame.
  const isTile = (r: CanvasItem, type: (t: string) => boolean) => r.kind === "tile" && type(r.node.kind.type);
  const account = [
    ...m.roots.filter((r) => r.id === "box:cloud" || isTile(r, (t) => t === "internet")).map((r) => r.id),
    ...m.roots.filter((r) => isTile(r, (t) => t !== "internet")).map((r) => r.id),
  ];
  // An app with who reaches it from the internet and the third parties it calls: what it lights,
  // its entry and its ends, none cut at an edge.
  const appIds = (name: string) => {
    const members = ix.snap.nodes.filter((n) => n.app?.value === name).map((n) => n.id);
    const outside = members.flatMap((id) => [...(ix.inc.get(id) ?? []).map((e) => e.from), ...(ix.out.get(id) ?? []).map((e) => e.to)]).filter((id) => ix.byId.get(id)?.kind.type === "internet" || layerOf(ix.byId.get(id)!) === "external");
    return drawn([...new Set([...outside, ...members])]);
  };
  const ids = place.kind === "flow" ? drawn(steps.flatMap((s) => [s.from, s.to])) : place.kind === "app" ? appIds(place.name) : account;
  return ids.length ? ids : null;
}

/**
 * When a component whose errors the caller sees depends directly on the component that reaches its
 * limit first, the two facts are one story: say which and how.
 */
export function pressure(ix: Index, errors: FlowErrors, weakest: string): { node: string; verb: string } | null {
  for (const [id] of errors.callerSees) {
    const e = (ix.out.get(id) ?? []).find((x) => x.to === weakest && x.kind !== "network_reachable");
    if (e) return { node: id, verb: edgeVerbTo(e.kind, ix.byId.get(weakest)?.kind.type) };
  }
  return null;
}
